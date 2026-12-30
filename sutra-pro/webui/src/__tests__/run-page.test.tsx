/** The Page tab of a run: the page being built, in a frame that is sandboxed and loaded by its address only, at laptop or phone width, drawn again while
 *  the team works, and a way to ask for a change to one part of it. Every URL is asserted exactly, and every URL is a read. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { PageView } from '../screens/team/page/PageView'
import { PAGE_RELOAD_MS } from '../screens/team/page/usePageReload'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { call, flow, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

const SOURCE = 'GET /api/artifact?name=site%2Findex.html&dept=web-design'
const FRAME = '/view?name=site%2Findex.html&dept=web-design'
const made = (...deliverables: object[]): Given['made'] => ({ deliverables, records: [] }) as unknown as Given['made']
const WEBSITE = { name: 'Website', label: 'Website', form: 'page', file: 'site/index.html', version: 2 }
const PAGE = `<!doctype html><html><body>
  <header id="top"><h1>Bean There</h1></header>
  <nav aria-label="Main menu"><a href="#menu">Menu</a></nav>
  <main><section id="menu"><h2>Menu</h2></section><section id="hours-and-map"><h2>Hours and map</h2></section></main>
  <footer><p>Call us</p></footer>
</body></html>`
const text = (body: string): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})
function boot(given: Given = {}, source: () => Response = () => text(PAGE), url = SOURCE): Mounted {
  h = routeFetch({ [url]: source })
  return mountRun(<PageView />, { state: { status: 'running' }, flows: [], made: made(WEBSITE), ...given })
}
const frame = (): HTMLIFrameElement => screen.getByTitle('Website')
const reads = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
/** The parts that can be asked about, once the page has been read. */
async function parts(): Promise<string[]> {
  await waitFor(() => expect(reads()).toHaveLength(1))
  await act(async () => new Promise<void>((r) => setTimeout(r, 20)))
  fireEvent.click(screen.getByRole('button', { name: 'Ask for a change' }))
  return within(await screen.findByRole('menu')).getAllByRole('menuitem').map((b) => b.textContent!)
}

describe('the frame', () => {
  it('is sandboxed exactly, and loaded by its address only; its source is read once, for the names of its parts', async () => {
    boot()
    expect(frame().getAttribute('sandbox')).toBe('')
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(frame().hasAttribute('srcdoc')).toBe(false)
    await waitFor(() => expect(reads()).toEqual([SOURCE]))
  })

  it('laptop and phone draw the same page at another width: nothing is read again and the frame stays closed', async () => {
    boot()
    const width = (): string => (frame().parentElement as HTMLElement).style.getPropertyValue('--w')
    expect(width()).toBe('1024px')
    expect(screen.getByRole('radio', { name: 'Laptop' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'Phone' }))
    expect(screen.getByRole('radio', { name: 'Phone' })).toBeChecked()
    expect(width()).toBe('344px')
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(frame().getAttribute('sandbox')).toBe('')
    await waitFor(() => expect(reads()).toEqual([SOURCE]))
  })

  it('says that the page is only here, and which part is newest', async () => {
    boot({ flows: [flow('W-1', { name: 'Top of the page' }), flow('W-2', { name: 'Menu' })], state: { status: 'running', call_log: [call(1, 'W-1', '09:10:00', 60), call(2, 'W-2', '09:20:00', 60)] } })
    expect(screen.getByText(/on this computer only/).parentElement).toHaveTextContent(/^on this computer only\. Newest: W2 Menu, .+$/)
    // where the line is too long the name gives way, and not the time after it
    expect(screen.getByTitle('W2 Menu')).toHaveClass('pf-name')
    await waitFor(() => expect(reads()).toEqual([SOURCE]))
  })

  it('today’s engine calls it a folder: the page that lies highest in it is the page, and it opens by the same address', async () => {
    const shop = (path: string): object => ({ name: path, label: path, form: 'folder', file: path, version: null })
    boot({ made: made(shop('shop/data.js'), shop('shop/help/index.html'), shop('shop/index.html')) }, () => text('<script src="data.js"></script>'), SOURCE.replace('site', 'shop'))
    expect(screen.getByTitle('shop/index.html')).toHaveAttribute('src', FRAME.replace('site', 'shop'))
    expect(screen.getByRole('link', { name: 'Open it in the browser' })).toHaveAttribute('href', FRAME.replace('site', 'shop'))
    expect(await screen.findByText('Shown without its scripts. Open it to see it work.')).toBeInTheDocument()
  })

  it('no page yet says so, for a run at work and for one that stopped', () => {
    boot({ made: made() })
    expect(screen.getByText('It shows here as soon as the first part of it is written.')).toBeInTheDocument()
    cleanup()
    boot({ made: made(), state: { status: 'idle' } })
    expect(screen.getByText('The run stopped before the first part of it was written.')).toBeInTheDocument()
    expect(reads()).toEqual([])
  })

  it('a saved run shows its own page, and nothing of it can be changed', () => {
    boot({ run: 'j2-1' }, undefined, `${SOURCE}&run=j2-1`)
    expect(frame().getAttribute('src')).toBe(`${FRAME}&run=j2-1`)
    expect(screen.queryByRole('button', { name: 'Ask for a change' })).toBeNull()
  })
})

describe('asking for a change', () => {
  it('names the page and its parts; a pick puts the words in the chat box and sends nothing', async () => {
    const page = boot()
    expect(await parts()).toEqual(['The whole page', 'Bean There', 'Main menu', 'Menu', 'Hours and map', 'footer'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hours and map' }))
    expect(page.went).toEqual([{ side: 'chat', of: '' }])
    expect(h!.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  it.each([
    ['has no parts to name', () => text('<html><body><p>Just words</p></body></html>')],
    ['cannot be read', () => errorEnvelope(404, 'not_found', 'no such file')],
  ])('a page that %s can still be asked about as a whole', async (_, source) => {
    const page = boot({}, source)
    await waitFor(() => expect(reads()).toHaveLength(1))
    await act(async () => new Promise<void>((r) => setTimeout(r, 20)))
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a change' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(page.went).toEqual([{ side: 'chat', of: '' }])
  })

  it('a script in the source of the page never runs and never reaches the app', async () => {
    const w = window as unknown as { __pwned?: number }
    boot({}, () =>
      text(`<html><body><script>window.__pwned = 1; document.title = 'PWNED'</script>
        <header id="top"><h1>Safe title<script>window.__pwned = 2</script></h1></header>
        <section id="evil"><h2><img src="x" onerror="window.__pwned = 3">Menu<style>PWNED{}</style></h2></section>
        <iframe src="javascript:window.__pwned = 4"></iframe></body></html>`),
    )
    expect(await parts()).toEqual(['The whole page', 'Safe title', 'Menu'])
    expect(w.__pwned).toBeUndefined()
    expect(document.title).not.toBe('PWNED')
    expect(document.documentElement.outerHTML).not.toMatch(/PWNED|__pwned/)
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(document.querySelectorAll('img[src="x"], script:not([src])')).toHaveLength(0)
  })
})

describe('drawing it again', () => {
  const pause = (): Promise<void> => act(async () => new Promise<void>((r) => setTimeout(r, PAGE_RELOAD_MS + 300)))

  it('a burst of news from the run draws it again once', async () => {
    boot()
    const first = frame()
    await waitFor(() => expect(reads()).toHaveLength(1))
    act(() => {
      for (let i = 0; i < 5; i += 1) h!.emit(i % 2 ? 'atom.updated' : 'task.updated', {})
    })
    expect(frame()).toBe(first)
    await waitFor(() => expect(frame()).not.toBe(first), { timeout: PAGE_RELOAD_MS + 3000 })
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(frame().getAttribute('sandbox')).toBe('')
    await waitFor(() => expect(reads()).toEqual([SOURCE, SOURCE]))
  }, 15000)

  it.each([
    ['a message in the chat', 'running', 'chat.message'],
    ['news after the run ended', 'idle', 'task.updated'],
  ])('%s does not', async (_, status, news) => {
    boot({ state: { status } })
    const first = frame()
    act(() => h!.emit(news, {}))
    await pause()
    expect(frame()).toBe(first)
  }, 10000)

  it('the button draws it again at once', async () => {
    boot()
    const first = frame()
    fireEvent.click(screen.getByRole('button', { name: 'Draw it again' }))
    expect(frame()).not.toBe(first)
    await waitFor(() => expect(reads()).toHaveLength(1))
  })
})
