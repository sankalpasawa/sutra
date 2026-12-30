/** What is written and not sent (lib/draft.ts), and the message box that keeps it (lib/keptRequest.ts).
 *
 *  One draft for each chat, in this browser only: the words, and the files that the server already holds. The tests hold the stored shape, the 14 days,
 *  the 30 newest, and that the box really writes, shows again and clears it, also after the window was closed.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AttachmentRef } from '../api/attachments'
import { Composer } from '../components/chat/Composer'
import { clearDraft, loadDraft, saveDraft } from '../lib/draft'

const KEY = (sid: string): string => `sutra:draft:${sid}`
const DAY = 24 * 60 * 60 * 1000
const words = (text: string): { text: string; files: AttachmentRef[] } => ({ text, files: [] })
const PRICES: AttachmentRef = { id: 'at1', name: 'prices.csv', kind: 'text', size: 3 } as AttachmentRef

/** A real Storage, in memory. This runner's `window.localStorage` is an empty object with none of
 *  the Storage methods (Node's own web storage shadows jsdom's), so the draft store has to be given
 *  a working one to be exercised at all. Insertion order is kept, as `key(i)`/`length` require. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null
  }
  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v))
  }
}

let store: MemoryStorage
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')

beforeEach(() => {
  store = new MemoryStorage()
  Object.defineProperty(window, 'localStorage', { value: store, configurable: true, writable: true })
})

afterEach(() => {
  if (realStorage) Object.defineProperty(window, 'localStorage', realStorage)
})

/* ---------------- the store ---------------- */

describe('a draft', () => {
  it('is kept under the name of its chat with its time, words and files, and is read back', () => {
    saveDraft('cs_x', { text: 'half a thought', files: [PRICES] })
    const kept = JSON.parse(localStorage.getItem(KEY('cs_x')) ?? '') as { t: string; f: unknown; at: number }
    expect(kept).toEqual({ t: 'half a thought', f: [PRICES], at: expect.any(Number) as number })
    expect(loadDraft('cs_x')).toMatchObject({ text: 'half a thought', files: [PRICES] })
  })

  it('is one for each chat, and an empty one is none', () => {
    saveDraft('cs_a', words('for A'))
    saveDraft('cs_b', words('for B'))
    expect([loadDraft('cs_a').text, loadDraft('cs_b').text]).toEqual(['for A', 'for B'])
    saveDraft('cs_a', words('   '))
    expect(localStorage.getItem(KEY('cs_a'))).toBeNull()
    expect(loadDraft('cs_a')).toEqual(words(''))
    clearDraft('cs_a')
    expect(loadDraft('cs_b').text).toBe('for B')
  })

  it('of files without words is a draft too', () => {
    saveDraft('cs_a', { text: '', files: [PRICES] })
    expect(loadDraft('cs_a').files).toEqual([PRICES])
  })

  it('goes after 14 days', () => {
    localStorage.setItem(KEY('cs_old'), JSON.stringify({ t: 'stale', at: Date.now() - 15 * DAY }))
    localStorage.setItem(KEY('cs_fresh'), JSON.stringify({ t: 'fresh', at: Date.now() - 13 * DAY }))
    expect(loadDraft('cs_old').text).toBe('')
    expect(localStorage.getItem(KEY('cs_old'))).toBeNull()
    expect(loadDraft('cs_fresh').text).toBe('fresh')
  })

  it('that is no draft is thrown away', () => {
    localStorage.setItem(KEY('cs_junk'), 'not json')
    localStorage.setItem(KEY('cs_noat'), JSON.stringify({ t: 'x' }))
    expect([loadDraft('cs_junk').text, loadDraft('cs_noat').text]).toEqual(['', ''])
    expect(localStorage.getItem(KEY('cs_junk'))).toBeNull()
  })

  it('has a plain name: nothing is written or read under any other', () => {
    saveDraft('../etc/passwd', words('nope'))
    expect(localStorage.length).toBe(0)
    expect(loadDraft('../etc/passwd').text).toBe('')
  })

  it('stays while it is one of the 30 newest', () => {
    const now = Date.now()
    for (let i = 0; i < 31; i += 1) localStorage.setItem(KEY(`cs_${String(i).padStart(2, '0')}`), JSON.stringify({ t: `d${i}`, at: now - (31 - i) * 1000 }))
    saveDraft('cs_new', words('the newest'))
    expect(localStorage.length).toBe(30)
    expect(loadDraft('cs_new').text).toBe('the newest')
    expect([localStorage.getItem(KEY('cs_00')), localStorage.getItem(KEY('cs_01'))]).toEqual([null, null])
    expect(loadDraft('cs_30').text).toBe('d30')
  })
})

/* ---------------- the message box ---------------- */

const composer = (sid = 'cs_x', Box: typeof Composer = Composer): ReturnType<typeof vi.fn> => {
  const onSend = vi.fn()
  render(<Box sid={sid} who="Pulse" placeholder="Say something" known replying={false} onSend={onSend} onStop={vi.fn()} />)
  return onSend
}
const area = (): HTMLTextAreaElement => screen.getByLabelText('Message Pulse')
const type = (text: string): void => void fireEvent.change(area(), { target: { value: text } })
const names = (): Array<string | null> => screen.queryAllByRole('listitem').map((l) => l.textContent)
const choose = (...files: File[]): void => void fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files } })
const file = (name: string): File => new File(['a,b'], name, { type: 'text/csv' })
/** Every file is taken, but not one named "bad". */
const uploads = (): unknown =>
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const { name } = JSON.parse(String(init.body)) as { name: string }
    const no = name.startsWith('bad')
    return Promise.resolve(new Response(JSON.stringify(no ? { error: { code: 'unsupported', message: `${name} cannot be read.` } } : { ...PRICES, id: name, name }), { status: no ? 415 : 200, headers: { 'Content-Type': 'application/json' } }))
  })

describe('the message box', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('shows the words again when the chat is opened again, each chat its own', () => {
    composer('cs_a')
    type('for A')
    cleanup()
    composer('cs_b')
    expect(area()).toHaveValue('')
    type('for B')
    cleanup()
    composer('cs_a')
    expect(area()).toHaveValue('for A')
    expect([loadDraft('cs_a').text, loadDraft('cs_b').text]).toEqual(['for A', 'for B'])
  })

  it('has the words and the files again after the window was closed', async () => {
    uploads()
    composer()
    type('compare these')
    choose(file('prices.csv'), file('bad.csv'), file('old prices.csv'))
    // one that is refused does not take the others with it
    expect(await screen.findByRole('alert')).toHaveTextContent('bad.csv cannot be read.')
    await waitFor(() => expect(names()).toEqual(['prices.csv', 'old prices.csv', 'bad.csvnot stored']))
    cleanup()
    vi.resetModules()
    const onSend = composer('cs_x', (await import('../components/chat/Composer')).Composer)
    expect(area()).toHaveValue('compare these')
    expect(names()).toEqual(['prices.csv', 'old prices.csv'])
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledWith('compare these', [expect.objectContaining({ name: 'prices.csv' }), expect.objectContaining({ name: 'old prices.csv' })])
    expect(localStorage.length).toBe(0)
  })

  it('a file that is still on its way arrives in the box of its chat, also when another page is open by then', async () => {
    let arrive = (): void => undefined
    vi.stubGlobal('fetch', () => new Promise((done) => (arrive = () => done(new Response(JSON.stringify(PRICES), { headers: { 'Content-Type': 'application/json' } })))))
    composer()
    type('compare these')
    choose(file('prices.csv'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled())
    await act(async () => {})
    cleanup()
    await act(async () => arrive())
    await waitFor(() => expect(loadDraft('cs_x').files).toEqual([PRICES]))
    composer()
    expect(names()).toEqual(['prices.csv'])
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
  })

  it('takes the files that can go; each other one stays in red with its reason, and nothing of it is sent', async () => {
    uploads()
    const onSend = composer()
    type('compare these')
    choose(file('prices.csv'), file('plan.xlsx'), new File([], 'nothing.md'), file('run.exe'))
    await waitFor(() => expect(names()).toEqual(['prices.csv', 'plan.xlsxsave it as CSV or PDF', 'nothing.mdempty', 'run.exenot a kind it can read']))
    expect(screen.getByRole('alert')).toHaveTextContent('The 3 files in red are not taken along. The team can read images, PDFs, Word and text files.')
    for (const name of ['plan.xlsx', 'nothing.md']) fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }))
    expect(screen.getByRole('alert')).toHaveTextContent('The file in red is not taken along.')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledWith('compare these', [expect.objectContaining({ name: 'prices.csv' })])
    expect(names()).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('takes ten files, those that are there already counted, and says at the eleventh why it stays', async () => {
    uploads()
    composer()
    choose(file('0.csv'))
    await waitFor(() => expect(names()).toEqual(['0.csv']))
    choose(...Array.from({ length: 10 }, (_, i) => file(`${i + 1}.csv`)))
    await waitFor(() => expect(screen.getByRole('button', { name: /^and 5 more/ })).toBeInTheDocument())
    expect(names()).toEqual(['10.csvonly 10 go along', '0.csv', '1.csv', '2.csv', '3.csv', '4.csv'])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add files' })).toBeEnabled())
    expect(loadDraft('cs_x').files).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'Take all out' }))
    expect(names()).toEqual([])
    expect(area()).toHaveFocus()
    expect(loadDraft('cs_x').files).toEqual([])
  })

  it('takes out also what is still on its way: it does not come back when it is stored, and the next file goes in', async () => {
    const held: Array<() => void> = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const { name } = JSON.parse(String(init.body)) as { name: string }
      if (name === '8.csv') await new Promise<void>((go) => void held.push(go))
      return new Response(JSON.stringify({ ...PRICES, id: name, name }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    composer()
    choose(...Array.from({ length: 10 }, (_, i) => file(`${i}.csv`)))
    await waitFor(() => expect(held).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Take all out' }))
    expect(screen.getByRole('button', { name: 'Add files' })).toBeEnabled()
    choose(file('next.csv'))
    await waitFor(() => expect(names()).toEqual(['next.csv']))
    held[0]()
    await new Promise((go) => setTimeout(go, 30))
    expect(names()).toEqual(['next.csv'])
    expect(loadDraft('cs_x').files.map((f) => f.name)).toEqual(['next.csv'])
  })

  it('takes the same file once, however often it is chosen', async () => {
    uploads()
    composer()
    choose(file('0.csv'))
    await waitFor(() => expect(loadDraft('cs_x').files).toHaveLength(1))
    choose(file('0.csv'), file('1.csv'))
    await waitFor(() => expect(loadDraft('cs_x').files.map((f) => f.name)).toEqual(['0.csv', '1.csv']))
  })

  it('adds a pasted picture; a table that brings a picture of itself along is words, and a note takes no files', async () => {
    uploads()
    composer()
    const image = (name: string): File => new File(['x'], name, { type: 'image/png' })
    fireEvent.paste(area(), { clipboardData: { files: [image('cells.png')], getData: () => 'a cell' } })
    fireEvent.paste(area(), { clipboardData: { files: [image('image.png')] } })
    await waitFor(() => expect(names()).toEqual(['image.png'])) // the first paste would stand before it
    await waitFor(() => expect(loadDraft('cs_x').files.map((f) => f.name)).toEqual(['image.png']))
    cleanup()
    render(<Composer sid="cs_note" who="Pulse" placeholder="Say something" known note replying={false} onSend={vi.fn()} onStop={vi.fn()} />)
    fireEvent.paste(area(), { clipboardData: { files: [file('prices.csv')] } })
    await act(async () => {})
    expect(names()).toEqual([])
  })

  it('never cuts a long text: the box has no maxLength, and 8,289 characters go out whole (D638)', () => {
    const onSend = composer()
    expect(area()).not.toHaveAttribute('maxlength')
    const brief = 'Build Pulse. '.repeat(700).slice(0, 8289)
    type(brief)
    fireEvent.keyDown(area(), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith(brief.trim(), [])
  })

  it('is empty once the line is sent', () => {
    const onSend = composer()
    type('ship it')
    fireEvent.keyDown(area(), { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith('ship it', [])
    expect(loadDraft('cs_x').text).toBe('')
    expect(area()).toHaveValue('')
  })
})
