import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { mapTemplateDetail } from '../api/templateDetail'
import { shareRefOf, usesWords } from '../screens/library/TemplatePanel'
import { wireTemplateDetail } from '../test/fixtures/library'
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

  it('an earlier version opens in its place, and each says what it changed', async () => {
    const { panel } = await open({}, { [`${READ}%402&family=library%2Fgoal%2Fwork%2Ftest-pulse-r1`]: wireTemplateDetail({ version: 2 }) })
    expect(panel).toHaveTextContent('2 fields are new: sender_count, thread_count.')
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Version' }), { target: { value: '2' } })
    await waitFor(() => expect(where()).toContain('%402'))
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Template' })).getByRole('combobox', { name: 'Version' })).toHaveValue('2'))
    expect(screen.getByRole('complementary', { name: 'Template' })).toHaveTextContent('The rules changed.')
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

it('names the template that is passed on by the parts of its family, and only one that was made here', () => {
  const ref = (over: Over) => shareRefOf(mapTemplateDetail(wireTemplateDetail(over)))
  expect(ref({})).toEqual({ kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 })
  expect(ref({ origin: 'starter' })).toBeNull()
  expect(ref({ family: 'somewhere/else' })).toBeNull()
})

describe('a template of a whole workflow', () => {
  const OF_FILES: Over = {
    kind: 'workflow', family: 'library/workflow-templates/mail-reader.md', type_label: 'Workflow', built_on: null, use_when: 'When mail is read', description: null, missing: 'No reader of mail', fields: [],
    files: [{ path: 'mail/reader.py', format: 'python' }, { path: 'mail/README.md', format: 'markdown' }],
    rules: [{ text: 'it defines fetch', type: 'defines', fields: ['mail/reader.py'], from: 'this template' }],
    unchecked: ['Only a person can hear the tone'],
    uses: [use({ outputs: [{ name: 'reader.py', exists: true }], reason: null }), use({ run: 'j2-w', workflow_name: 'Read the bills', checks: 'failed', reason: null })], uses_total: 2, summary: { fields: 0, rules: 1, uses: 2, runs: 2, last_used: '2026-12-01' },
  }
  const show = async (over: Over = {}): Promise<HTMLElement> => {
    await mountLibrary(at, { [READ]: wireTemplateDetail({ ...OF_FILES, ...over }) })
    const panel = await screen.findByRole('complementary', { name: 'Template' })
    await within(panel).findByText('mail/reader.py')
    return panel
  }

  it('says what it is for, how it went, the files it makes with what code checks in each, and what it does not check', async () => {
    const panel = await show()
    expect(panel).toHaveTextContent('When mail is read. Used by 2 workflows, and 1 of the 2 that ended passed.')
    const files = within(part(panel, 'The files it makes, and what code checks')).getAllByRole('listitem').map((x) => x.textContent)
    expect(files[0]).toBe('mail/reader.py pythonit defines fetch')
    expect(files.at(-1)).toBe('mail/README.md markdownOnly that it is there.')
    expect(part(panel, 'Code does not check')).toHaveTextContent('Only a person can hear the tone')
    for (const gone of ['It names no fields.', 'No reason was written down.', 'No workflow has used it yet.']) expect(panel).not.toHaveTextContent(gone)
  })

  it('says why it was made in words of its own, and which files it gives when nobody wrote when to take it', async () => {
    const panel = await show({ use_when: null })
    expect(panel).toHaveTextContent('It gives the 2 files below. Used by 2 workflows')
    expect(within(panel).getByText('Made because this was missing: No reader of mail.')).toBeInTheDocument()
  })

  it('names who used it, and what one of them made with it', async () => {
    const panel = await show()
    expect(within(part(panel, 'Used last by')).getAllByRole('link').map((x) => x.textContent)).toEqual(['W3.2 Read the mail', 'W3.2 Read the bills'])
    expect(within(part(panel, 'What Read the mail made with it')).getByRole('link', { name: 'reader.py' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'What Read the bills made with it' })).toBeNull()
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
