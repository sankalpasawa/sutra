import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mapSkillDetail } from '../api/skillDetail'
import { skillTitle } from '../screens/library/words'
import { libraryPage, wireSkill, wireSkillDetail, wireTrial } from '../test/fixtures/library'
import { errorEnvelope } from '../test/liveHarness'
import { listed, mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** The shelf of skills, one skill beside it, and its text. */
afterEach(teardownLibrary)

const PAGE = 'GET /api/vault/library?kind=skill&offset=0&limit=10'
const page = (...items: unknown[]) => libraryPage('skill', items, items.length, 0, 10, { agent: items.length, proven: 1, provisional: 1, dropped: 1 })
const SKILL = 'read-a-list-1'
const ONE = `GET /api/vault/skill?name=${SKILL}`
const row = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(name) }).closest('[role="row"]') as HTMLElement

describe('the shelf', () => {
  it('says what each teaches, where it stands, how its builds went and where it comes from; a long line stays one line and is whole in its title', async () => {
    const long = 'What a mail needs so that it arrives '.repeat(12).trim()
    await mountLibrary('/library?tab=skills', {
      [PAGE]: page(wireTrial(1, { description: long }), wireTrial(2, { status: 'proven', used: 9, passed: 9, from: 'rewrite' }), wireTrial(3, { status: 'dropped', used: 0, passed: 0, from: 'internet' }), wireSkill(4, 3)),
    })
    await screen.findByRole('button', { name: /Read a list 1/ })
    expect(within(row('Read a list 1')).getByTitle(long)).toHaveClass('k-ell')
    for (const words of ['on trial', '2 of 3', 'the Planner']) expect(row('Read a list 1')).toHaveTextContent(words)
    for (const words of ['proven', '9 of 9', 'a builder’s notes']) expect(row('Read a list 2')).toHaveTextContent(words)
    for (const words of ['dropped', 'not used yet', 'a listed source']) expect(row('Read a list 3')).toHaveTextContent(words)
    for (const words of ['Rule number 1', 'rules', 'not counted']) expect(row('Skill 4')).toHaveTextContent(words)
  })

  it('asks the server for those that stand where you choose', async () => {
    const { net } = await mountLibrary('/library?tab=skills', { [PAGE]: page(wireTrial(1)), 'GET /api/vault/library?kind=skill&standing=dropped&offset=0&limit=10': page() })
    await screen.findByRole('button', { name: /Read a list 1/ })
    fireEvent.click(screen.getByRole('radio', { name: 'Dropped 1' }))
    expect(await screen.findByText('No skill stands here')).toBeInTheDocument()
    expect(where()).toBe('/library?tab=skills&standing=dropped')
    expect(listed(net, 'skill').at(-1)).toBe('standing=dropped&offset=0&limit=10')
  })

  it('without any skill it says when the first one comes', async () => {
    await mountLibrary('/library?tab=skills', { [PAGE]: libraryPage('skill', [], 0, 0, 10) })
    expect(await screen.findByText('No skills yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Settings for skills' })).toBeInTheDocument()
  })

  it('is read again when you come back to the window: a test runs outside it', async () => {
    const { net } = await mountLibrary('/library?tab=skills')
    await screen.findByRole('button', { name: /Read a list 1/ })
    fireEvent.focus(window)
    await waitFor(() => expect(listed(net, 'skill')).toHaveLength(2))
  })
})

describe('one skill', () => {
  const open = async (over: Record<string, unknown> = {}, at = `/library?tab=skills&entry=${SKILL}`): Promise<HTMLElement> => {
    await mountLibrary(at, { [ONE]: wireSkillDetail(over) })
    const panel = await screen.findByRole('complementary', { name: 'Skill' })
    await within(panel).findByText('Where it comes from')
    return panel
  }

  it('on trial: what that means, how its builds went, what it still needs, where it comes from and who used it', async () => {
    const panel = await open()
    for (const words of ['On trial: it stays only if builds with it do better than builds without.', '3 builds used it, 2 passed.', 'It needs 1 more build before it can be tested.', 'The Planner wrote it, ', 'It was needed for this: Read a list']) expect(panel).toHaveTextContent(words)
    expect(within(panel).getByRole('img', { name: 'passed' }).closest('li')).toHaveTextContent('Read the list')
    const failed = within(panel).getByRole('img', { name: 'did not pass' }).closest('li') as HTMLElement
    expect(failed).toHaveTextContent('W3.1')
    expect(failed).toHaveAttribute('title', '3 tries. two columns were swapped')
    expect(within(failed).queryByRole('link')).toBeNull() // this computer no longer lists that run
    expect(within(panel).queryByText('Its test')).toBeNull()
  })

  it('every version says its number, and every build that read it can be opened, also the one that did not pass', async () => {
    const [good, bad] = wireSkillDetail().uses as object[]
    await mountLibrary(`/library?tab=skills&entry=${SKILL}`, { [PAGE]: page(wireTrial(1)), [ONE]: wireSkillDetail({ uses: [...Array(9).fill(good), bad], use_total: 10 }) })
    const panel = await screen.findByRole('complementary', { name: 'Skill' })
    expect(await within(panel).findByText(/^Version 2: Corrected/)).toBeInTheDocument()
    expect(within(panel).getByText(/^Version 1: The Planner wrote it/)).toBeInTheDocument()
    expect(within(panel).queryByRole('img', { name: 'did not pass' })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Show all 10' }))
    expect(within(panel).getByRole('img', { name: 'did not pass' })).toBeInTheDocument()
  })

  it('ready for its test: what the test is, that it spends, and the command the server sent for this computer', async () => {
    const panel = await open({ ready: true, waiting: null, test_command: 'python -m tests --data-dir "C:/x"', test_shell: 'PowerShell', replay_workflow: 'Read the list' })
    const test = within(panel).getByRole('heading', { name: 'Its test' }).closest('section') as HTMLElement
    for (const words of ['once with the skill and once without: Read the list', 'It spends model calls', 'run this command in PowerShell', 'python -m tests --data-dir "C:/x"']) expect(test).toHaveTextContent(words)
    expect(within(test).getByRole('button', { name: /Copy/ })).toBeInTheDocument()
  })

  it('dropped: says why, and is never ready for a test', async () => {
    const panel = await open({ status: 'dropped', why: 'builds without it passed more often', ready: true })
    expect(panel).toHaveTextContent('It was dropped: builds without it passed more often.')
    expect(within(panel).queryByText('Its test')).toBeNull()
  })

  it('from a builder that read an earlier version: says so and opens that text', async () => {
    const panel = await open({}, `/library?tab=skills&entry=${SKILL}%401`)
    expect(panel).toHaveTextContent('You came from a builder that read version 1. Version 2 is the one of now.')
    expect(within(panel).getByRole('link', { name: 'Read version 1' })).toHaveAttribute('href', expect.stringMatching(/entry=read-a-list-1%401.*read=1/))
  })
})

describe('its text', () => {
  const at = `/library?tab=skills&entry=${SKILL}&read=1`
  const doc = (path: string): string => `GET /api/vault/doc?path=${encodeURIComponent(`library/workflow-skills/${path}`)}`
  const TEXT = '# Read a list\n\nRead this first.\n\n## How\n\n1. Open it\n\n## Faults\n\n- None yet'
  const table = { [ONE]: wireSkillDetail(), [doc('read-a-list-1.md')]: { content: TEXT }, [doc('read-a-list-1/v1.md')]: { content: '# Old\n\nThe older words.' } }

  it('is drawn whole with its title once, what is on the page, and where each version came from', async () => {
    await mountLibrary(at, table)
    expect(await screen.findByText('Read this first.')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { name: 'Read a list 1' })).toHaveLength(1)
    const nav = await screen.findByRole('navigation', { name: 'On this page' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Faults' }))
    expect(screen.getByRole('heading', { name: 'Faults' })).toHaveFocus()
    expect(screen.getByText(/^Version 2, .*Corrected from a builder’s notes\.$/)).toBeInTheDocument()
  })

  it('its text is copied as it is written', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText } }))
    try {
      await mountLibrary(at, table)
      await screen.findByText('Read this first.')
      fireEvent.click(screen.getByRole('button', { name: 'Copy the text' }))
      expect(await screen.findByText('Copied.')).toBeInTheDocument()
      expect(writeText).toHaveBeenCalledWith(TEXT)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('an earlier version is chosen at the top', async () => {
    await mountLibrary(at, table)
    fireEvent.change(await screen.findByRole('combobox', { name: 'Version' }), { target: { value: '1' } })
    expect(await screen.findByText('The older words.')).toBeInTheDocument()
    expect(where()).toContain('entry=read-a-list-1%401')
  })

  it('a version whose text cannot be read never shows the text of another', async () => {
    await mountLibrary(at, { ...table, [doc('read-a-list-1/v1.md')]: () => errorEnvelope(500, 'internal', 'x') })
    await screen.findByText('Read this first.')
    fireEvent.change(screen.getByRole('combobox', { name: 'Version' }), { target: { value: '1' } })
    expect(await screen.findByText('The text could not be read')).toBeInTheDocument()
    expect(screen.queryByText('Read this first.')).toBeNull()
  })

  it('a version whose text is gone says so; a text that cannot be read is read again', async () => {
    const gone = wireSkillDetail({ versions: [{ version: 2, at: null, path: null, from: null, made_by: null }] })
    const { unmount } = await mountLibrary(at, { [ONE]: gone })
    expect(await screen.findByText('This version has no text any more')).toBeInTheDocument()
    unmount()
    teardownLibrary()
    let up = false
    await mountLibrary(at, { ...table, [doc('read-a-list-1.md')]: () => (up ? { content: TEXT } : errorEnvelope(500, 'internal', 'x')) })
    await screen.findByText('The text could not be read')
    up = true
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Read this first.')).toBeInTheDocument()
  })
})

it('the mapping keeps only what is recorded', () => {
  expect(mapSkillDetail(null)).toBeNull()
  const d = mapSkillDetail(wireSkillDetail({ versions: [{ version: 0 }, { version: 1, from: 'magic' }], uses: [{ run: '' }, { run: 'r', passed: 'yes' }], use_total: undefined }))
  expect(d?.versions).toEqual([{ version: 1, at: null, path: null, from: null, madeBy: null }])
  expect(d?.uses).toMatchObject([{ run: 'r', passed: false, team: null, notes: [] }])
  expect(d?.useTotal).toBe(1)
  expect(skillTitle('read-a-price-list')).toBe('Read a price list')
  expect(skillTitle('Payments - rules')).toBe('Payments - rules')
})
