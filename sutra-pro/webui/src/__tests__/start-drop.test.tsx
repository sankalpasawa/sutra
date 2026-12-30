/** What is dropped on Start or on the New project form. A folder starts a project from it, in the desktop app only: a browser cannot say where a
 *  folder is. Files go along with the request. The drop and the desktop bridge are fakes. */
import { act, cleanup, createEvent, fireEvent, screen, waitFor } from '@testing-library/react'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { StartScreen } from '../screens/StartScreen'
import { csv, here, openPage, say, words } from '../test/startKit'
import type { Page } from '../test/startKit'

interface Tree {
  [name: string]: Tree | null
}
/** A folder's listing: null is a file, an object a folder; `broken` makes it unreadable. */
function dirEntry(name: string, tree: Tree, broken = false): unknown {
  return {
    isDirectory: true,
    name,
    createReader: () => {
      let sent = false
      return {
        readEntries: (ok: (batch: unknown[]) => void, fail: (e: Error) => void) => {
          if (broken) return fail(new Error('denied'))
          const batch = sent ? [] : Object.entries(tree).map(([n, sub]) => (sub ? dirEntry(n, sub) : { isDirectory: false, name: n }))
          sent = true
          ok(batch)
        },
      }
    },
  }
}
type Item = { file: File; entry: unknown }
const folder = (name: string, tree: Tree = {}, broken = false): Item => ({ file: new File([], name), entry: dirEntry(name, tree, broken) })
const plain = (file: File): Item => ({ file, entry: { isDirectory: false, name: file.name } })
const drag = (...items: Item[]) => ({
  dataTransfer: { types: ['Files'], files: items.map((i) => i.file), items: items.map((i) => ({ kind: 'file', type: i.file.type, getAsFile: () => i.file, webkitGetAsEntry: () => i.entry })) },
})
const desktop = (pathForFile: unknown): void => void ((window as unknown as { sutraDesktop: unknown }).sutraDesktop = { pathForFile })
const area = (): HTMLElement => screen.getByRole('region', { name: 'Start' })
const overlay = (): string => document.querySelector('.st-drop')?.textContent ?? ''

let p: Page
const start = async (): Promise<void> => {
  p = openPage(<StartScreen />)
  await screen.findByRole('button', { name: '$20 budget' })
}
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  expect(stray).toEqual([])
})

describe('while something is dragged over the page', () => {
  it('says what a folder and what a file will do, because only the drop tells them apart; in a browser it is files; it goes when the drag leaves', async () => {
    desktop(() => '/x')
    await start()
    fireEvent.dragOver(area(), drag(folder('cafe-site')))
    expect(overlay()).toBe('Drop it hereA folder starts a project of its own. A file goes along with your request.')
    fireEvent.dragOver(area(), drag(plain(csv())))
    expect(overlay()).toContain('Drop them to take them along')
    const inside = createEvent.dragLeave(area())
    Object.defineProperty(inside, 'relatedTarget', { value: words() })
    fireEvent(area(), inside)
    expect(overlay()).not.toBe('')
    fireEvent.dragLeave(area())
    expect(overlay()).toBe('')
    delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
    cleanup()
    p.close()
    await start()
    fireEvent.dragOver(area(), drag(folder('cafe-site')))
    expect(overlay()).toContain('Drop them to take them along')
  })

  it('leaves a drag that is not files to the browser', async () => {
    await start()
    const over = createEvent.dragOver(area(), { dataTransfer: { types: ['text/plain'], items: [], files: [] } })
    fireEvent(area(), over)
    expect(over.defaultPrevented).toBe(false)
    expect(overlay()).toBe('')
  })
})

describe('a dropped folder', () => {
  it('opens the New project form with its path, its name and the number of its files', async () => {
    desktop(() => '/Users/me/cafe-site')
    await start()
    say('a booking page')
    fireEvent.drop(words(), drag(folder('cafe-site', { 'index.html': null, img: { 'a.png': null, 'b.png': null } })))
    expect(screen.getByText(/Counting the files in cafe-site…/)).toBeInTheDocument()
    await waitFor(() => expect(here()).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=3 {"left":""}'))
  })
  it('that cannot be counted still starts the project; of several the first counts, and the form says which were left out; a file beside it goes along', async () => {
    desktop((f: File) => `C:\\work\\${f.name}`)
    const left = 'two and three were left out: a project has one folder.'
    await start()
    fireEvent.drop(area(), drag(folder('one', {}, true), plain(csv()), folder('two'), folder('three')))
    expect(screen.getByRole('button', { name: 'Take prices.csv out' })).toBeInTheDocument()
    await waitFor(() => expect(here()).toBe(`/new?folder=C%3A%5Cwork%5Cone&name=one {"left":"${left}"}`))
    cleanup()
    p.net.restore()
    p = openPage(<NewProjectScreen />, {}, { pathname: '/new', search: '?folder=C%3A%5Cwork%5Cone&name=one', state: { left } })
    expect(screen.getByText(left)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take prices.csv out' })).toBeInTheDocument()
    await screen.findByRole('button', { name: '$20 budget' })
  })
  it('says why it cannot be used: no desktop app, or no place on the disk', async () => {
    await start()
    fireEvent.drop(area(), drag(folder('cafe-site'), plain(csv())))
    expect(screen.getByText(/Folders can be started from the desktop app\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take prices.csv out' })).toBeInTheDocument() // the file beside it is taken
    expect(here()).toBe('/')
    cleanup()
    p.close()
    desktop(() => '')
    await start()
    fireEvent.drop(area(), drag(folder('cafe-site')))
    expect(screen.getByText(/That folder could not be read/)).toBeInTheDocument()
    expect(here()).toBe('/')
  })
  it('on the New project form fills in the folder and the name there', async () => {
    desktop(() => '/Users/me/cafe-site')
    p = openPage(<NewProjectScreen />, {}, '/new')
    await screen.findByRole('button', { name: '$20 budget' })
    fireEvent.drop(screen.getByRole('textbox', { name: 'Name' }), drag(folder('cafe-site', { 'index.html': null })))
    expect(await screen.findByText('/Users/me/cafe-site, 1 file')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('cafe-site')
  })
})

describe('files', () => {
  it('dropped anywhere on the page, or pasted in the box, go with the request', async () => {
    await start()
    fireEvent.drop(area(), drag(plain(csv())))
    expect(screen.getByRole('button', { name: 'Take prices.csv out' })).toBeInTheDocument()
    fireEvent.paste(words(), { clipboardData: { files: [csv('rooms.csv')] } })
    expect(screen.getByRole('button', { name: 'Take rooms.csv out' })).toBeInTheDocument()
    expect(p.writes()).toEqual([])
  })
})
