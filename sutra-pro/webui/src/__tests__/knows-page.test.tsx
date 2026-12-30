/** The page "What the team knows": the files, the rules and the remembered facts of one project, and the text that goes to the model. Every button is pressed
 *  and what it sends is read. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { KnowsPage, TeamKnows } from '../screens/team/knows/KnowsPage'
import { PID, projectReads } from '../test/fixtures/project/wire'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

const AT = '/api/teams/pulse'
const FILE = { id: 'pf_1', name: 'brief.md', kind: 'text', size: 2048, chars: 1860, enabled: true, added_at: '2026-11-02T10:00:00Z', reference_only: false }
const PHOTO = { ...FILE, id: 'pf_2', name: 'shop.png', kind: 'image', size: 3 * 1024 * 1024, enabled: false, reference_only: true }
const files = (list: object[], max = 50): object => ({
  files: list,
  totals: { files: list.length, bytes: 0, chars: 0 },
  mode: 'whole',
  limits: { max_files: max, max_bytes: 20971520, max_chars: 400000, instructions_chars: 4000, memory_entries: 30, entry_chars: 300, whole_chars: 50000 },
})
const RULES = { text: 'Keep it plain.', rev: 'one', updated_at: null, max_chars: 4000 }
const MEMORY = {
  enabled: true,
  entries: [
    { n: 2, text: 'British English.', source: 'owner', at: '2026-11-01T09:00:00Z', ref: '', on: true },
    { n: 1, text: 'A warm palette.', source: 'chat', at: '2026-10-30T15:00:00Z', ref: 's_1', on: true },
  ],
  rev: 'mem1',
  max_entries: 30,
  entry_chars: 300,
}
const SENT = { off: false, mode: 'whole', sig: 's', chat_stable: 'The chat text', chat_context: '', run_block: 'The request text', parts: [], files_used: ['brief.md'], files_total: 1, memory_on: true, sizes: { chat_stable: 0, chat_context: 0, run_block: 0 } }

let h: Harness
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  expect(h.unmatched()).toEqual([])
  h.restore()
})
const table = (over: RouteTable = {}): RouteTable => ({
  [`GET ${AT}/files`]: files([FILE, PHOTO]),
  [`GET ${AT}/instructions`]: RULES,
  [`GET ${AT}/memory`]: MEMORY,
  [`GET ${AT}/context`]: SENT,
  [`GET ${AT}/context?message=`]: SENT,
  ...over,
})
const show = (): void =>
  void render(
    <MemoryRouter>
      <KnowsPage deptId="pulse" name="Pulse" crumbs={[]} />
    </MemoryRouter>,
  )
async function open(over: RouteTable = {}): Promise<void> {
  h = routeFetch(table(over))
  show()
  await screen.findByRole('region', { name: 'Your files' })
}
const region = (name: string): HTMLElement => screen.getByRole('region', { name })
const press = (where: HTMLElement, name: string | RegExp): void => void fireEvent.click(within(where).getByRole('button', { name }))
/** What the call that is being answered brought along. */
const last = (): unknown => h.calls().at(-1)?.body
const sent = (): unknown[] => h.calls().filter((c) => c.method !== 'GET').map((c) => [c.method, c.url.slice(AT.length), c.body])
/** Presses a bin, and lets this much of the time for Undo pass. */
function takeOut(text: string, name: string, ms: number): void {
  vi.useFakeTimers()
  press(row(text), name)
  act(() => void vi.advanceTimersByTime(ms))
  vi.useRealTimers()
}
const row = (text: string): HTMLElement => screen.getByText(text).closest('li')!

describe('your files', () => {
  it('each with its size, its day and whether it goes along; switched, renamed', async () => {
    await open({ [`PATCH ${AT}/files/pf_1`]: FILE })
    expect(row('brief.md')).toHaveTextContent('2 KB')
    expect(row('shop.png')).toHaveTextContent('3 MB')
    expect(row('shop.png')).toHaveTextContent('only its name goes along, switched off')
    expect(within(row('shop.png')).queryByRole('button', { name: 'shop.png' })).toBeNull() // a picture has no words to show
    fireEvent.click(within(row('brief.md')).getByRole('switch', { name: 'Use brief.md' }))
    await waitFor(() => expect(sent()).toHaveLength(1))
    await waitFor(() => expect(within(row('brief.md')).getByRole('button', { name: 'Rename brief.md' })).toBeEnabled())

    press(row('brief.md'), 'Rename brief.md')
    const box = screen.getByRole('textbox', { name: 'Rename: brief.md' })
    fireEvent.change(box, { target: { value: 'other.md' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    press(row('brief.md'), 'Rename brief.md')
    const again = screen.getByRole('textbox', { name: 'Rename: brief.md' })
    expect(again).toHaveValue('brief.md') // Escape gave the old name back
    fireEvent.change(again, { target: { value: ' the brief.md ' } })
    fireEvent.keyDown(again, { key: 'Enter' })
    await waitFor(() => expect(sent()).toHaveLength(2))
    expect(sent()).toEqual([
      ['PATCH', '/files/pf_1', { enabled: false }],
      ['PATCH', '/files/pf_1', { name: 'the brief.md' }],
    ])
  })

  it('a new name can be left again with the cross: the old one stands, and nothing is sent', async () => {
    await open()
    press(row('brief.md'), 'Rename brief.md')
    fireEvent.change(screen.getByRole('textbox', { name: 'Rename: brief.md' }), { target: { value: 'other.md' } })
    fireEvent.click(screen.getByRole('button', { name: 'Leave it as it was' }))
    expect(screen.queryByRole('textbox', { name: 'Rename: brief.md' })).toBeNull()
    expect(row('brief.md')).toBeInTheDocument()
    expect(sent()).toEqual([])
  })

  it('files and a whole folder are each asked for in a window of their own', async () => {
    const asked: (string | null)[] = []
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) { asked.push(this.getAttribute('aria-label')) })
    try {
      await open()
      for (const name of ['Some files…', 'A whole folder…']) {
        fireEvent.click(within(region('Your files')).getAllByRole('button').find((b) => b.getAttribute('aria-haspopup') === 'menu')!)
        fireEvent.click(await screen.findByRole('menuitem', { name }))
      }
      expect(asked).toEqual(['Files to add', 'A folder to add'])
    } finally {
      click.mockRestore()
    }
  })

  it('one that is taken out leaves the list at once and the team only after ten seconds; Undo puts it back where it stood', async () => {
    await open({ [`DELETE ${AT}/files/pf_1`]: { ok: true } })
    const names = (): (string | null)[] => within(region('Your files')).getAllByRole('switch').map((s) => s.getAttribute('aria-label'))
    const both = names()
    takeOut('brief.md', 'Take out brief.md', 9_000)
    expect(screen.queryByText('brief.md')).toBeNull()
    expect(screen.getByText('“brief.md” is taken out.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(names()).toEqual(both)
    takeOut('brief.md', 'Take out brief.md', 9_000)
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    expect(names()).toEqual(both)
    expect(sent()).toEqual([])

    takeOut('brief.md', 'Take out brief.md', 10_500)
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    await waitFor(() => expect(sent()).toEqual([['DELETE', '/files/pf_1', undefined]]))
    expect(names()).toEqual(['Use shop.png'])
  })

  it('a second one sends the first at once, and leaving the page or the window sends what still waits', async () => {
    await open({ [`DELETE ${AT}/files/pf_1`]: { ok: true }, [`DELETE ${AT}/files/pf_2`]: { ok: true }, [`DELETE ${AT}/memory/1`]: MEMORY })
    press(row('brief.md'), 'Take out brief.md')
    press(row('shop.png'), 'Take out shop.png')
    expect(sent()).toEqual([['DELETE', '/files/pf_1', undefined]])
    expect(screen.getByText('“shop.png” is taken out.')).toBeInTheDocument()
    fireEvent(window, new Event('pagehide'))
    expect(sent()).toHaveLength(2)
    press(row('A warm palette.'), 'Forget A warm palette.')
    expect(sent()).toHaveLength(2)
    cleanup()
    expect(sent().slice(1)).toEqual([['DELETE', '/files/pf_2', undefined], ['DELETE', '/memory/1', undefined]])
  })

  it('one that the server does not let go is back, with the reason', async () => {
    await open({ [`DELETE ${AT}/files/pf_1`]: () => errorEnvelope(409, 'read_only', 'This project was deleted.') })
    takeOut('brief.md', 'Take out brief.md', 10_500)
    expect(await within(region('Your files')).findByRole('alert')).toHaveTextContent('This project was deleted.')
    expect(row('brief.md')).toBeInTheDocument()
  })

  it('a file that is added again after it was taken out stays: the old one goes first', async () => {
    await open({ [`DELETE ${AT}/files/pf_1`]: { ok: true }, [`POST ${AT}/files`]: FILE })
    press(row('brief.md'), 'Take out brief.md')
    fireEvent.change(screen.getByLabelText('Files to add'), { target: { files: [new File(['hi'], 'brief.md')] } })
    await waitFor(() => expect(sent().map((c) => (c as string[])[0])).toEqual(['DELETE', 'POST']))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('files are added one by one; one that is refused is named, and the next one still goes', async () => {
    await open({ [`POST ${AT}/files`]: () => ((last() as { name: string }).name === 'a.bin' ? errorEnvelope(422, 'bad', 'This kind of file cannot be read.') : FILE) })
    fireEvent.change(screen.getByLabelText('Files to add'), { target: { files: [new File(['1'], 'a.bin'), new File(['2'], '.hidden'), new File(['hi'], 'b.txt')] } })
    expect(await within(region('Your files')).findByRole('alert')).toHaveTextContent('a.bin: This kind of file cannot be read.')
    expect(sent()).toEqual([['POST', '/files', { name: 'a.bin', content_b64: btoa('1') }], ['POST', '/files', { name: 'b.txt', content_b64: btoa('hi') }]])
  })

  it('all of them go only after a question', async () => {
    await open({ [`DELETE ${AT}/files`]: { ok: true } })
    const askAll = (): void => {
      press(region('Your files'), 'Add')
      fireEvent.click(screen.getByRole('menuitem', { name: 'Take all files out…' }))
    }
    askAll()
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Take all files out?' }), { key: 'Escape' })
    expect(sent()).toEqual([])
    askAll()
    press(screen.getByRole('dialog', { name: 'Take all files out?' }), 'Take them out')
    await waitFor(() => expect(sent()).toEqual([['DELETE', '/files', undefined]]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('the words of a file open beside the page; one that cannot be read says so', async () => {
    let n = 0
    await open({ [`GET ${AT}/files/pf_1/content`]: () => (n++ === 0 ? errorEnvelope(500, 'boom', 'boom') : { id: 'pf_1', name: 'brief.md', text: 'We sell bread.', chars: 14, truncated: true }) })
    press(row('brief.md'), 'brief.md')
    const beside = screen.getByRole('complementary', { name: 'brief.md' })
    expect(await within(beside).findByRole('alert')).toHaveTextContent('This file could not be read.')
    press(beside, 'Try again')
    expect(await within(beside).findByText('We sell bread.')).toBeInTheDocument()
    expect(beside).toHaveTextContent('These are its first 14 characters.')
    press(beside, 'Close')
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})

describe('your rules', () => {
  const type = (text: string): void => void fireEvent.change(screen.getByRole('textbox', { name: 'Your rules' }), { target: { value: text } })

  it('are saved against the version they were read as', async () => {
    let now = RULES
    await open({ [`GET ${AT}/instructions`]: () => now, [`PUT ${AT}/instructions`]: () => (now = { ...RULES, text: (last() as { text: string }).text, rev: 'two' }) })
    expect(within(region('Your rules')).getByRole('button', { name: 'Save' })).toBeDisabled()
    type('Be short.')
    press(region('Your rules'), 'Save')
    expect(await within(region('Your rules')).findByText('Saved')).toBeInTheDocument()
    expect(sent()).toEqual([['PUT', '/instructions', { text: 'Be short.', rev: 'one' }]])
  })

  it('changed in another window meanwhile: nothing is lost, the owner chooses', async () => {
    let now = RULES
    await open({ [`GET ${AT}/instructions`]: () => now, [`PUT ${AT}/instructions`]: () => ((last() as { rev: string }).rev === now.rev ? now : errorEnvelope(409, 'busy', 'moved on')) })
    now = { ...RULES, text: 'Be loud.', rev: 'two' }
    type('Be short.')
    press(region('Your rules'), 'Save')
    expect(await within(region('Your rules')).findByRole('alert')).toHaveTextContent('The saved rules are newer than yours: they were changed somewhere else.')
    expect(screen.getByRole('textbox', { name: 'Your rules' })).toHaveValue('Be short.')
    await waitFor(() => {
      press(region('Your rules'), 'Show those')
      expect(screen.getByRole('textbox', { name: 'Your rules' })).toHaveValue('Be loud.')
    })
  })
})

describe('what is written and not saved', () => {
  const rules = (): HTMLElement => screen.getByRole('textbox', { name: 'Your rules' })
  /** The app is closed and opened again: only what the browser stored is left. */
  async function openAgain(over: RouteTable = {}): Promise<void> {
    cleanup()
    h.restore()
    vi.resetModules()
    const fresh = await import('../screens/team/knows/KnowsPage')
    h = routeFetch(table(over))
    const lib = await import('@testing-library/react')
    const router = await import('react-router-dom')
    const { createElement } = await import('react')
    lib.render(createElement(router.MemoryRouter, null, createElement(fresh.KnowsPage, { deptId: 'pulse', name: 'Pulse', crumbs: [] })))
    await screen.findByRole('region', { name: 'Your files' })
  }

  it('is there again after leaving the page, and after the app was closed; the page says that it is not saved', async () => {
    await open()
    expect(region('Your rules')).not.toHaveTextContent('Not saved yet')
    fireEvent.change(rules(), { target: { value: 'Be short.\nBe kind.' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Something to remember' }), { target: { value: 'No jokes.' } })
    expect(region('Your rules')).toHaveTextContent('Not saved yet')
    cleanup()
    show()
    await screen.findByRole('region', { name: 'Your files' })
    expect(rules()).toHaveValue('Be short.\nBe kind.')
    expect(region('Your rules')).toHaveTextContent('Not saved yet')
    await openAgain()
    expect(rules()).toHaveValue('Be short.\nBe kind.')
    expect(screen.getByRole('textbox', { name: 'Something to remember' })).toHaveValue('No jokes.')
    expect(sent()).toEqual([])
  })

  it('rules that were changed somewhere else meanwhile do not replace it; keeping it saves it over the newer ones', async () => {
    await open()
    fireEvent.change(rules(), { target: { value: 'Be short.' } })
    let now = { ...RULES, text: 'Be loud.', rev: 'two' }
    await openAgain({ [`GET ${AT}/instructions`]: () => now, [`PUT ${AT}/instructions`]: () => (now = { ...RULES, text: 'Be short.', rev: 'three' }) })
    expect(within(region('Your rules')).getByRole('alert')).toHaveTextContent('The saved rules are newer than yours')
    expect(rules()).toHaveValue('Be short.')
    press(region('Your rules'), 'Keep mine')
    press(region('Your rules'), 'Save')
    expect(await within(region('Your rules')).findByText('Saved')).toBeInTheDocument()
    expect(sent()).toEqual([['PUT', '/instructions', { text: 'Be short.', rev: 'two' }]])
    await openAgain({ [`GET ${AT}/instructions`]: { ...RULES, text: 'Be plain.', rev: 'four' } })
    expect(rules()).toHaveValue('Be plain.') // what was saved is no draft any more
  })
})

describe('what it remembers', () => {
  it('says where each line is from; a line is added, changed and forgotten; the whole can be off', async () => {
    await open({ [`POST ${AT}/memory`]: MEMORY.entries[0]!, [`PUT ${AT}/memory`]: MEMORY, [`DELETE ${AT}/memory/1`]: MEMORY, [`PUT ${AT}/memory/settings`]: MEMORY })
    const it = region('What it remembers')
    expect(row('British English.')).toHaveTextContent('you wrote it')
    expect(row('A warm palette.')).toHaveTextContent('from the chat')
    const ready = async (n: number): Promise<void> => {
      await waitFor(() => expect(sent()).toHaveLength(n))
      await waitFor(() => expect(within(it).getByRole('switch', { name: 'Remember' })).toBeEnabled())
    }
    fireEvent.change(within(it).getByRole('textbox', { name: 'Something to remember' }), { target: { value: ' No jokes. ' } })
    press(it, 'Add')
    await ready(1)
    expect(within(it).getByRole('textbox', { name: 'Something to remember' })).toHaveValue('')
    fireEvent.click(within(row('A warm palette.')).getByRole('switch', { name: 'Use A warm palette.' }))
    await ready(2)
    takeOut('A warm palette.', 'Forget A warm palette.', 1_000)
    expect(screen.getByText('“A warm palette.” is forgotten.')).toBeInTheDocument()
    expect(sent()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    takeOut('A warm palette.', 'Forget A warm palette.', 10_500)
    await ready(3)
    fireEvent.click(within(it).getByRole('switch', { name: 'Remember' }))
    await ready(4)
    expect(sent()).toEqual([
      ['POST', '/memory', { text: 'No jokes.' }],
      ['PUT', '/memory', { entries: [{ n: 2, text: 'British English.', on: true }, { n: 1, text: 'A warm palette.', on: false }], rev: 'mem1' }],
      ['DELETE', '/memory/1', undefined],
      ['PUT', '/memory/settings', { enabled: false }],
    ])
  })

  it('a list that moved on meanwhile is said, and read again', async () => {
    await open({ [`PUT ${AT}/memory`]: () => errorEnvelope(409, 'busy', 'moved on') })
    fireEvent.click(within(row('A warm palette.')).getByRole('switch', { name: 'Use A warm palette.' }))
    expect(await within(region('What it remembers')).findByRole('alert')).toHaveTextContent('The list was changed in another window.')
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'GET' && c.url === `${AT}/memory`)).toHaveLength(2))
  })
})

describe('the page', () => {
  it('shows the very text that goes along, folded under its length', async () => {
    await open()
    const fold = screen.getByRole('button', { name: /^What goes to the model with each request/ })
    expect(fold).toHaveTextContent('3 words')
    expect(fold).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(fold)
    expect(screen.getByText('The request text')).toBeInTheDocument()
    expect(screen.getByText('The chat text')).toBeInTheDocument()
  })

  it('a project that knows nothing says what to add; a failed read says so and is tried again', async () => {
    await open({ [`GET ${AT}/files`]: files([]), [`GET ${AT}/memory`]: { ...MEMORY, entries: [] }, [`GET ${AT}/instructions`]: { ...RULES, text: '' } })
    expect(region('Your files')).toHaveTextContent('No files yet.')
    expect(region('What it remembers')).toHaveTextContent('Nothing yet.')
    cleanup()
    h.restore()
    let n = 0
    h = routeFetch(table({ [`GET ${AT}/memory`]: () => (n++ === 0 ? errorEnvelope(500, 'boom', 'It did not answer.') : MEMORY) }))
    show()
    expect(await screen.findByText('What the team knows could not be read')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('region', { name: 'Your files' })).toBeInTheDocument()
  })
})

describe('from a project of several teams', () => {
  it('the way back leads to that project, and another of its teams can be chosen in the same place', async () => {
    const own = (id: string): RouteTable => Object.fromEntries(Object.entries(table()).map(([k, v]) => [k.replace('/pulse/', `/${id}/`), v]))
    h = routeFetch({
      ...own('words'), ...own('pages'), ...projectReads(), 'GET /api/needs-you': [], 'GET /api/sections': { version: 1, sections: [] },
      'GET /api/departments/words': { id: 'words', name: 'Words' }, 'GET /api/departments/pages': { id: 'pages', name: 'Pages' },
      'GET /api/departments': ['words', 'pages', 'launch'].map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) })),
    })
    render(
      <MemoryRouter initialEntries={[`/team/words/knows?project=${PID}`]}>
        <Routes>
          <Route path="/team/:deptId/knows" element={<TeamKnows />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('link', { name: 'Launch notes site' })).toHaveAttribute('href', `/project/${PID}`)
    const choose = screen.getByRole('combobox', { name: 'Which team' })
    await waitFor(() => expect(within(choose).getAllByRole('option').map((o) => o.textContent)).toEqual(['Words', 'Pages', 'Launch']))
    fireEvent.change(choose, { target: { value: 'pages' } })
    expect(await screen.findByRole('link', { name: 'Pages' })).toHaveAttribute('href', '/team/pages')
    await screen.findByRole('region', { name: 'Your files' })
    expect(screen.getByRole('link', { name: 'Launch notes site' })).toBeInTheDocument()
  })
})
