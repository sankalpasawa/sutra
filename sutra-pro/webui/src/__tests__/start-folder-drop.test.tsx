import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

/** N09-DROP, N09-FLOW (Start side), S02-DROP: the whole Start page takes a drop. A drag over it says what a drop will do; a dropped FOLDER
 *  starts the folder-first flow on the New project page (desktop app only: it is the only place a page can learn a folder's path); dropped
 *  FILES attach as they always did. The DataTransfer and the desktop bridge are fakes; the page's fetch is the exact-URL harness. */

const HINT = 'Drop a folder anywhere to start from what you have.'
const NEEDS_DESKTOP = 'Folders can be started from the desktop app.'

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  expect(stray).toEqual([])
})

function Where(): JSX.Element {
  const here = useLocation()
  return <output data-testid="loc">{here.pathname + here.search}</output>
}

async function mount(routes: Parameters<typeof startReads>[0] = {}): Promise<void> {
  net = routeFetch(startReads(routes))
  render(
    <MemoryRouter>
      <StartScreen />
      <Where />
    </MemoryRouter>,
  )
  await screen.findByRole('option', { name: 'Website' }) // the composer is complete
}

/** A dragleave that says where the drag went (jsdom has no DragEvent, so the init's relatedTarget would be dropped). */
function dragLeave(from: HTMLElement, to: EventTarget | null): void {
  const event = createEvent.dragLeave(from)
  Object.defineProperty(event, 'relatedTarget', { value: to })
  fireEvent(from, event)
}

const where = (): string => screen.getByTestId('loc').textContent ?? ''
const startPage = (): HTMLElement => document.querySelector('.start-frame') as HTMLElement
const overlay = (): string | null => document.querySelector('.start-drop')?.textContent ?? null

/** A directory entry whose listing is `tree` ({name: tree-or-null}): a null is a file, an object a folder; `broken` makes the reader fail. */
interface Tree {
  [name: string]: Tree | null
}
function dirEntry(name: string, tree: Tree, broken = false): unknown {
  return {
    isDirectory: true,
    isFile: false,
    name,
    createReader: () => {
      let sent = false
      return {
        readEntries: (ok: (batch: unknown[]) => void, fail: (e: Error) => void) => {
          if (broken) return fail(new Error('denied'))
          const batch = sent ? [] : Object.entries(tree).map(([n, sub]) => (sub ? dirEntry(n, sub) : { isDirectory: false, isFile: true, name: n }))
          sent = true
          ok(batch)
        },
      }
    },
  }
}

const folderFile = (name: string): File => new File([], name) // what the browser hands over for a folder: an empty, typeless File
function dragOf(items: Array<{ file: File; entry: unknown }>): { dataTransfer: unknown } {
  return {
    dataTransfer: {
      types: ['Files'],
      files: items.map((i) => i.file),
      items: items.map((i) => ({ kind: 'file', type: i.file.type, getAsFile: () => i.file, webkitGetAsEntry: () => i.entry })),
    },
  }
}
const aFolder = (name: string, tree: Tree = {}, broken = false): { file: File; entry: unknown } => ({ file: folderFile(name), entry: dirEntry(name, tree, broken) })
const aFile = (name: string, type = 'text/plain'): { file: File; entry: unknown } => ({
  file: new File(['hello'], name, { type }),
  entry: { isDirectory: false, isFile: true, name },
})

/** window.sutraDesktop as the desktop app's preload gives it. */
function withBridge(pathOf: (file: File) => string): ReturnType<typeof vi.fn> {
  const pathForFile = vi.fn(pathOf)
  ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder: async () => null, pathForFile }
  return pathForFile
}

const CAFE = { 'index.html': null, 'menu.pdf': null, assets: { 'logo.png': null, 'hero.jpg': null, 'fonts.css': null } }

describe('the drag over Start says what a drop will do', () => {
  it('names a folder (typeless file item) and says the originals stay where they are, in the desktop app', async () => {
    withBridge(() => '/Users/me/cafe-site')
    await mount()
    expect(overlay()).toBeNull() // nothing before a drag
    fireEvent.dragOver(startPage(), dragOf([aFolder('cafe-site')]))
    expect(overlay()).toBe('Drop to start a project from this folderYour originals stay where they are.')
  })

  it('names files for a drag of typed files, and goes away when the drag leaves the page', async () => {
    withBridge(() => '/x')
    await mount()
    const over = fireEvent.dragOver(startPage(), dragOf([aFile('brief.md', 'text/markdown')]))
    expect(over).toBe(false) // preventDefault: without it the browser opens the file instead
    expect(overlay()).toBe('Drop files to attach themYour originals stay where they are.')

    dragLeave(startPage(), document.body)
    expect(overlay()).toBeNull()
  })

  it('stays while the drag moves between parts of the page, and leaves a drag that is not files alone', async () => {
    withBridge(() => '/x')
    await mount()
    fireEvent.dragEnter(startPage(), dragOf([aFile('brief.md')]))
    expect(overlay()).not.toBeNull()
    dragLeave(startPage(), screen.getByRole('textbox', { name: /describe what to make/i }))
    expect(overlay()).not.toBeNull() // still inside the page

    dragLeave(startPage(), null) // out of the window
    expect(overlay()).toBeNull()

    const text = fireEvent.dragOver(startPage(), { dataTransfer: { types: ['text/plain'], files: [], items: [] } })
    expect(text).toBe(true) // not ours: the page lets the text drag be
    expect(overlay()).toBeNull()
  })

  it('does not promise a folder in a browser: a folder-looking drag says files', async () => {
    await mount() // no window.sutraDesktop
    fireEvent.dragOver(startPage(), dragOf([aFolder('cafe-site')]))
    expect(overlay()).toBe('Drop files to attach themYour originals stay where they are.')
  })

  it('is drawn on the page, not in the scroller, and takes no pointer: it covers the page without hiding the drop target', async () => {
    withBridge(() => '/x')
    await mount()
    fireEvent.dragOver(startPage(), dragOf([aFile('a.md')]))
    const box = document.querySelector('.start-drop') as HTMLElement
    expect(box.parentElement).toBe(startPage())
    expect(box.parentElement).not.toHaveClass('start')
    expect(box).toHaveAttribute('role', 'status')
  })
})

describe('a dropped folder starts the folder-first flow', () => {
  it('opens New project with the folder path, its name and its file count (exact address)', async () => {
    const pathForFile = withBridge(() => '/Users/me/cafe-site')
    await mount()
    const dropped = aFolder('cafe-site', CAFE)
    fireEvent.drop(startPage(), dragOf([dropped]))

    await waitFor(() => expect(where()).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=5'))
    expect(pathForFile).toHaveBeenCalledTimes(1)
    expect(pathForFile).toHaveBeenCalledWith(dropped.file)
    expect(overlay()).toBeNull()
    expect(net.calls().filter((c) => c.method !== 'GET')).toEqual([]) // starting a flow writes nothing and spends nothing
  })

  it('is taken wherever on the page it lands, not only on the composer', async () => {
    withBridge(() => '/Users/me/cafe-site')
    await mount()
    fireEvent.drop(document.querySelector('.start-heading') as HTMLElement, dragOf([aFolder('cafe-site', { a: null })]))
    await waitFor(() => expect(where()).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=1'))
  })

  it('leaves the count out when the listing cannot be read: the folder is still started', async () => {
    withBridge(() => '/Users/me/cafe-site')
    await mount()
    fireEvent.drop(startPage(), dragOf([aFolder('cafe-site', CAFE, true)]))
    await waitFor(() => expect(where()).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site'))
  })

  it('names the project for the path\'s last part, whatever the slashes, and encodes what an address cannot hold', async () => {
    withBridge(() => 'C:\\Users\\me\\My Café & Co\\')
    await mount()
    fireEvent.drop(startPage(), dragOf([aFolder('My Café & Co', {})]))
    await waitFor(() => expect(where()).toBe('/new?folder=C%3A%5CUsers%5Cme%5CMy+Caf%C3%A9+%26+Co%5C&name=My+Caf%C3%A9+%26+Co&files=0'))
  })

  it('says so, and goes nowhere, when the desktop app cannot say where the folder is', async () => {
    withBridge(() => '')
    await mount()
    fireEvent.drop(startPage(), dragOf([aFolder('cafe-site', CAFE)]))
    expect(await screen.findByText('That folder could not be read. Choose it on the New project page instead.')).toHaveAttribute('role', 'status')
    expect(where()).toBe('/')
  })

  it('takes the first folder of a drop that holds several', async () => {
    const pathForFile = withBridge((file) => `/Users/me/${file.name}`)
    await mount()
    fireEvent.drop(startPage(), dragOf([aFolder('first', { a: null }), aFolder('second', { a: null })]))
    await waitFor(() => expect(where()).toBe('/new?folder=%2FUsers%2Fme%2Ffirst&name=first&files=1'))
    expect(pathForFile).toHaveBeenCalledTimes(1)
  })
})

describe('without the desktop app', () => {
  it('says "Folders can be started from the desktop app." for a dropped folder, and does not navigate or attach it', async () => {
    await mount()
    expect(screen.queryByText(HINT)).toBeNull() // the footer hint only exists where a folder drop works
    fireEvent.drop(startPage(), dragOf([aFolder('cafe-site', CAFE)]))

    expect(await screen.findByText(NEEDS_DESKTOP)).toHaveAttribute('role', 'status')
    expect(screen.getAllByText(NEEDS_DESKTOP)).toHaveLength(1)
    expect(where()).toBe('/')
    expect(document.querySelectorAll('.file-chip')).toHaveLength(0)
  })

  it('shows the footer hint only when the desktop bridge can take a folder', async () => {
    withBridge(() => '/x')
    await mount()
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })

  it('does not show the hint for a bridge that cannot read a dropped file path (an older desktop app)', async () => {
    ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = { chooseFolder: async () => null }
    await mount()
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('clears the line when the next drag starts', async () => {
    await mount()
    fireEvent.drop(startPage(), dragOf([aFolder('cafe-site')]))
    expect(await screen.findByText(NEEDS_DESKTOP)).toBeInTheDocument()
    fireEvent.dragOver(startPage(), dragOf([aFile('a.md')]))
    expect(screen.queryByText(NEEDS_DESKTOP)).toBeNull()
  })
})

describe('dropped files attach as before', () => {
  const upload = { 'POST /api/chats/cs_org/attachments': { id: 'c'.repeat(64), name: 'brief.md', kind: 'text', size: 5 } }
  const withBytes = (f: File): File => {
    Object.defineProperty(f, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
    return f
  }

  it('attaches a dropped file, on the page and not only on the composer, in the desktop app too', async () => {
    withBridge(() => '/x')
    await mount(upload)
    const file = withBytes(aFile('brief.md', 'text/markdown').file)
    fireEvent.drop(document.querySelector('.start-heading') as HTMLElement, dragOf([{ file, entry: { isDirectory: false, isFile: true, name: 'brief.md' } }]))

    const chip = screen.getByText('brief.md').closest('.file-chip')!
    await waitFor(() => expect(chip).toHaveClass('file-chip-ready'))
    expect(net.calls().filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', url: '/api/chats/cs_org/attachments', body: { name: 'brief.md', content_b64: 'aGVsbG8=' } },
    ])
    expect(where()).toBe('/')
  })

  it('attaches a pasted file', async () => {
    await mount(upload)
    const file = withBytes(new File(['hello'], 'brief.md', { type: 'text/markdown' }))
    fireEvent.paste(screen.getByRole('textbox', { name: /describe what to make/i }), { clipboardData: { files: [file] } })
    await waitFor(() => expect(screen.getByText('brief.md').closest('.file-chip')).toHaveClass('file-chip-ready'))
  })

  it('attaches the files of a drop that also held a folder when there is no desktop app, and says what happened to the folder', async () => {
    await mount(upload)
    const file = withBytes(aFile('brief.md', 'text/markdown').file)
    await act(async () => {
      fireEvent.drop(startPage(), dragOf([aFolder('cafe-site'), { file, entry: { isDirectory: false, isFile: true, name: 'brief.md' } }]))
    })
    expect(screen.getByText(NEEDS_DESKTOP)).toBeInTheDocument()
    expect(screen.getByText('brief.md')).toBeInTheDocument()
    expect(document.querySelectorAll('.file-chip')).toHaveLength(1)
  })

  it('leaves a drop that is not files alone', async () => {
    withBridge(() => '/x')
    await mount()
    const handled = fireEvent.drop(startPage(), { dataTransfer: { types: ['text/plain'], files: [], items: [] } })
    expect(handled).toBe(true) // the page did not take it over (no preventDefault)
    expect(document.querySelectorAll('.file-chip')).toHaveLength(0)
    expect(where()).toBe('/')
  })
})
