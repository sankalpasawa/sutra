/** Wave 11 FEAT-WEB, the Page tab of the team page: the page being built in a sandboxed frame (WEB-PAGE), at laptop or phone width (WEB-DEVICE), and a
 *  way to ask for a change to one part of it (WEB-CHANGE). The served team page is stubbed with the live harness: a URL that is not in a table
 *  is a failure, and every URL is asserted exactly. Nothing here starts a run or a model call: every URL is a GET. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS, docReads } from '../test/fixtures/teamNeighbours'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { sessionWire } from '../test/fixtures/chatWire'
import { TeamScreen } from '../screens/TeamScreen'
import { PAGE_RELOAD_MS } from '../screens/team/page/usePageReload'

const SID = 'cs_27a6fc733411'
const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running', session_id: SID }
const STATE = 'GET /api/state?dept=web-design&since=0'
/** A running team is read again (every 2 s, and on a stream frame) for the chat rows after the ones held: the fixture holds 6, none are new. */
const STATE_AGAIN = 'GET /api/state?dept=web-design&since=6'
const ARTS = 'GET /api/artifacts?dept=web-design'
const SOURCE = 'GET /api/artifact?name=site%2Findex.html&dept=web-design'
const FRAME = '/view?name=site%2Findex.html&dept=web-design'
const CHAT: RouteTable = {
  [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'department', node_id: 'web-design' }),
  [`GET /api/chats/${SID}/messages?after=0&limit=200`]: { messages: [], next_after: 0 },
}

const part = (sec: string, name: string, st: string, person = 'dev', over: Record<string, unknown> = {}) => ({
  sec,
  name,
  doc: 'site',
  kind: 'developer',
  person,
  st,
  fixing: false,
  fixes: 0,
  workflows: [`W-${sec}`],
  ...over,
})
const PARTS = [part('a', 'Top of the page', 'done', 'kabir'), part('b', 'Menu', 'done', 'mira'), part('c', 'Hours and map', 'doing'), part('d', 'Photos', 'next', 'kabir')]
const state = (over: Record<string, unknown> = {}, parts: unknown[] = PARTS) => ({
  ...fixture,
  status: 'running',
  step: 4,
  page: 'website',
  output_label: 'website',
  studio: { schema: 'studio/1', parts, stream: [], qsec: null, done: 2, total: parts.length },
  ...over,
})
const WEBSITE = { name: 'Website', label: 'Website', form: 'page', file: 'site/index.html', version: 2 }
const LISTING = { deliverables: [WEBSITE], records: [] }
const PAGE_HTML = `<!doctype html><html><body>
  <header id="top"><h1>Bean There</h1></header>
  <nav aria-label="Main menu"><a href="#menu">Menu</a></nav>
  <main>
    <section id="menu"><h2>Menu</h2><p>Filter coffee</p></section>
    <section id="hours-and-map"><h2>Hours and map</h2></section>
    <section id="contact"></section>
  </main>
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

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

// the document viewer's own read of a part's record (the maker and check chip): none is kept for the Website part, which is what a 404 says
const NO_RECORD: RouteTable = { 'GET /api/record?dept=web-design&art=Website': () => new Response('{"error":"no such part"}', { status: 404, headers: { 'Content-Type': 'application/json' } }) }

function boot(extra: RouteTable = {}, path = '/team/web-design?tab=page', st: object = state(), listing: object = LISTING): void {
  h = routeFetch({ ...TEAM_NEIGHBOURS, ...CHAT, 'GET /api/departments/web-design': DEPT, [STATE]: st, [STATE_AGAIN]: () => ({ ...(st as object), chat: [] }), [ARTS]: listing, [SOURCE]: () => text(PAGE_HTML), ...NO_RECORD, ...extra })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const frame = (): HTMLIFrameElement => document.querySelector('iframe') as HTMLIFrameElement
const panel = (): HTMLElement => screen.getByRole('tabpanel')
const tabs = (): string[] => within(screen.getByRole('tablist', { name: 'What the team made' })).getAllByRole('tab').map((t) => t.textContent ?? '')

describe('WEB-PAGE: the Page tab', () => {
  it('is the first tab of a team that builds a page, and it is not there for a team that builds none', async () => {
    boot({}, '/team/web-design?tab=page')
    await screen.findByRole('tab', { name: 'Page' })
    expect(tabs()).toEqual(['Page', 'Result', 'Files', 'How it was made', 'Map'])
    expect(screen.getByRole('tab', { name: 'Page' })).toHaveAttribute('aria-selected', 'true')
    cleanup()
    h!.restore()
    // no page type on the run and no page among what it made: no tab, and ?tab=page is no tab either (it falls back to How it was made)
    boot({}, '/team/web-design?tab=page', state({ page: '' }), { deliverables: [], records: [] })
    await screen.findByRole('tab', { name: 'How it was made' })
    expect(tabs()).toEqual(['Result', 'Files', 'How it was made', 'Map'])
    expect(screen.getByRole('tab', { name: 'How it was made' })).toHaveAttribute('aria-selected', 'true')
  })

  it('a run that made a page shows the tab even when the run does not name its page type', async () => {
    boot({}, '/team/web-design', state({ page: '' }))
    await waitFor(() => expect(tabs()[0]).toBe('Page'))
  })

  it('shows the page in a frame that is sandboxed (exactly), loaded by src only, and reads the page source once for its parts', async () => {
    boot()
    await waitFor(() => expect(frame()).not.toBeNull())
    expect(frame().getAttribute('sandbox')).toBe('')
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(frame().hasAttribute('srcdoc')).toBe(false)
    expect(frame().getAttribute('title')).toBe('Website')
    await screen.findByText('Live preview: it reloads as the team works')
    await waitFor(() => expect(urls()).toContain(SOURCE))
    expect(urls().filter((u) => u === SOURCE)).toHaveLength(1)
    expect(urls().filter((u) => u.includes('/view'))).toEqual([]) // the frame is the browser's, not fetch's
  })

  it('lists how far the plan is, closed until opened: done, working on it, up next, in the team\'s own words', async () => {
    boot()
    const plan = await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Parts of the plan/ })
    expect(plan).toHaveAttribute('aria-expanded', 'false')
    expect(plan).toHaveTextContent('2 of 4 made')
    fireEvent.click(plan)
    const rows = Array.from(panel().querySelectorAll('.pp-row')).map((r) => [r.querySelector('.pp-row-name')?.textContent, r.querySelector('.pp-row-note')?.textContent])
    expect(rows).toEqual([
      ['Top of the page', 'Done'],
      ['Menu', 'Done'],
      ['Hours and map', 'Dev is building this'],
      ['Photos', 'Up next'],
    ])
  })

  it('draws only the parts of the page, never the parts of another document', async () => {
    const mixed = [...PARTS, part('e', 'Scope', 'done', 'mira', { doc: 'prd' })]
    boot({}, '/team/web-design?tab=page', state({}, mixed))
    const plan = await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Parts of the plan/ })
    fireEvent.click(plan)
    expect(plan).toHaveTextContent('2 of 4 made')
    expect(Array.from(panel().querySelectorAll('.pp-row-name')).map((n) => n.textContent)).toEqual(['Top of the page', 'Menu', 'Hours and map', 'Photos'])
  })

  it('pages the plan: eight a page, never one endless list', async () => {
    const many = Array.from({ length: 11 }, (_, i) => part(`s${i}`, `Part ${i + 1}`, 'next'))
    boot({}, '/team/web-design?tab=page', state({}, many))
    fireEvent.click(await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Parts of the plan/ }))
    const names = (): string[] => Array.from(panel().querySelectorAll('.pp-row-name')).map((n) => n.textContent ?? '')
    expect(names()).toHaveLength(8)
    fireEvent.click(within(panel()).getByRole('button', { name: /Next/ }))
    expect(names()).toEqual(['Part 9', 'Part 10', 'Part 11'])
  })

  it('says it honestly when the page is not written yet, and when no run has started a page', async () => {
    boot({}, '/team/web-design?tab=page', state(), { deliverables: [], records: [] })
    expect(await screen.findByText('The page is not written yet. It shows here as soon as the team has made the first part.')).toBeInTheDocument()
    expect(frame()).toBeNull()
    expect(urls()).not.toContain(SOURCE)
    cleanup()
    h!.restore()
    boot({}, '/team/web-design?tab=page', state({}, []), { deliverables: [], records: [] })
    expect(await screen.findByText('No page yet. It shows here, live, once the team starts building it.')).toBeInTheDocument()
  })

  it('a saved run shows its own page: the run is on the frame and on the source read', async () => {
    h = routeFetch({
      ...TEAM_NEIGHBOURS,
      ...docReads('web-design', 'j2-1'),
      ...CHAT,
      'GET /api/departments/web-design': DEPT,
      'GET /api/state?dept=web-design&since=0&run=j2-1': state({ status: 'idle', saved: 'j2-1' }),
      'GET /api/artifacts?dept=web-design&run=j2-1': LISTING,
      'GET /api/artifact?name=site%2Findex.html&dept=web-design&run=j2-1': () => text(PAGE_HTML),
    })
    render(
      <MemoryRouter initialEntries={['/team/web-design?tab=page&run=j2-1']}>
        <Routes>
          <Route path="/team/:deptId" element={<TeamScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(frame()).not.toBeNull())
    expect(frame().getAttribute('src')).toBe('/view?name=site%2Findex.html&dept=web-design&run=j2-1')
    expect(await screen.findByText('The page as it was made')).toBeInTheDocument()
  })
})

describe('WEB-DEVICE: laptop and phone width', () => {
  it('Laptop is 1280 wide and Phone 390, by a transform only, and the frame stays sandboxed with the same src', async () => {
    boot()
    await waitFor(() => expect(frame()).not.toBeNull())
    const device = (): HTMLElement => document.querySelector('.pf-device') as HTMLElement
    const laptop = screen.getByRole('button', { name: 'Laptop' })
    const phone = screen.getByRole('button', { name: 'Phone' })
    expect(laptop).toHaveAttribute('aria-pressed', 'true')
    expect(phone).toHaveAttribute('aria-pressed', 'false')
    expect(device().style.width).toBe('1280px')
    expect(device().closest('.pf-stage')).toHaveAttribute('data-device', 'laptop')
    fireEvent.click(phone)
    expect(device().style.width).toBe('390px')
    expect(device().closest('.pf-stage')).toHaveAttribute('data-device', 'phone')
    expect(phone).toHaveAttribute('aria-pressed', 'true')
    expect(device().style.transform).toBe('translateX(-50%) scale(1)')
    expect(frame().getAttribute('sandbox')).toBe('')
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(frame().hasAttribute('srcdoc')).toBe(false)
    // no request for the change of width: the same page, drawn narrower
    expect(urls().filter((u) => u === SOURCE)).toHaveLength(1)
  })

  it('every page view has the switch: a page result and a page file in the Files tab', async () => {
    const record = {
      schema: 'run-output/1',
      receipt: 'rr-build-1',
      status: 'passed',
      exit: 0,
      folder: '/x/out',
      folder_shown: '~/out',
      command: ['python', 'a.py'],
      started_at: '2026-11-27T05:00:00',
      ended_at: '2026-11-27T05:00:02',
      stdout: { tail: '', lines_total: 0, truncated: false },
      stderr: { tail: '', lines_total: 0, truncated: false },
      files: { created: [], changed: [], deleted: [] },
      main_result: { path: 'site/index.html', size: 4096, text: true, copied: true, lines: 80 },
      results: [],
    }
    const groups = { schema: 'artifacts-groups/1', main: 'website', groups: [{ id: 'g', rows: [{ real_runs: [{ id: 'rr-build-1', run_output: 'run_output/rr-build-1.json', workflow: 'build', t: '2026-11-27T05:00:02', exit: 0, result: 'site/index.html' }] }] }] }
    boot(
      {
        'GET /api/artifacts/groups?dept=web-design': groups,
        'GET /api/run-output?dept=web-design&id=rr-build-1': record,
      },
      '/team/web-design?tab=result',
    )
    await waitFor(() => expect(frame()).not.toBeNull())
    expect(frame().getAttribute('src')).toBe('/api/run-output/view?dept=web-design&id=rr-build-1')
    expect(frame().getAttribute('sandbox')).toBe('')
    expect(screen.getByRole('button', { name: 'Phone' })).toBeInTheDocument()
    cleanup()
    h!.restore()
    boot({ 'GET /api/artifacts/groups?dept=web-design': { schema: 'artifacts-groups/1', main: '', groups: [] } }, '/team/web-design?tab=result')
    await waitFor(() => expect(frame()).not.toBeNull())
    expect(frame().getAttribute('src')).toBe(FRAME)
    expect(screen.getByRole('button', { name: 'Laptop' })).toBeInTheDocument()
  })
})

describe('WEB-CHANGE: ask for a change to a part', () => {
  it('lists the parts of the page from its source, closed until opened, and each one carries its own Ask for a change', async () => {
    boot()
    const list = await within(await screen.findByRole('tabpanel')).findByRole('button', { name: /Parts of the page/ })
    expect(list).toHaveAttribute('aria-expanded', 'false')
    await waitFor(() => expect(list).toHaveTextContent('6 parts'))
    fireEvent.click(list)
    const asks = within(panel()).getAllByRole('button', { name: /^Ask for a change to / }).filter((b) => b.textContent === 'Ask for a change')
    expect(asks.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Ask for a change to Bean There',
      'Ask for a change to Main menu',
      'Ask for a change to Menu',
      'Ask for a change to Hours and map',
      'Ask for a change to Contact',
      'Ask for a change to footer',
    ])
    expect(Array.from(panel().querySelectorAll('.pp-kind')).map((k) => k.textContent)).toEqual(['header', 'nav', 'section', 'section', 'section', 'footer'])
  })

  it('opens Asha\'s chat with "On the <part>: " in the message box, the cursor at its end, and sends nothing', async () => {
    boot()
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the page/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a change to Hours and map' }))
    await waitFor(() => expect(where()).toBe('/team/web-design?tab=page&chat=1'))
    const box = (await screen.findByRole('textbox', { name: 'Message Asha' })) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('On the Hours and map: '))
    await waitFor(() => expect(document.activeElement).toBe(box))
    expect(box.selectionStart).toBe('On the Hours and map: '.length)
    // asking is not sending: nothing was written to the server (every call so far is a read)
    expect(h!.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('asks again for another part with the chat already open: the box takes the new words', async () => {
    boot()
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the page/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a change to Menu' }))
    const box = (await screen.findByRole('textbox', { name: 'Message Asha' })) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('On the Menu: '))
    fireEvent.change(box, { target: { value: 'On the Menu: add tea' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a change to Hours and map' }))
    await waitFor(() => expect(box.value).toBe('On the Hours and map: '))
  })

  it('the whole page has its own Ask for a change, always there, and it starts "On the page: "', async () => {
    boot()
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a change to the page' }))
    const box = (await screen.findByRole('textbox', { name: 'Message Asha' })) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('On the page: '))
  })

  it('a page with no parts to name says so and leaves the whole-page ask', async () => {
    boot({ [SOURCE]: () => text('<html><body><p>Just words</p></body></html>') })
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the page/ }))
    expect(await screen.findByText('The page has no parts to name yet. Ask for a change to the page as a whole.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask for a change to the page' })).toBeInTheDocument()
  })

  it('a page whose source cannot be read says so, and the whole-page ask still works', async () => {
    boot({ [SOURCE]: () => errorEnvelope(404, 'not_found', 'no such file') })
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the page/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The page could not be read, so its parts are not listed.')
    fireEvent.click(screen.getByRole('button', { name: 'Ask for a change to the page' }))
    const box = (await screen.findByRole('textbox', { name: 'Message Asha' })) as HTMLTextAreaElement
    await waitFor(() => expect(box.value).toBe('On the page: '))
  })

  it('a script in the page source never runs and never reaches the app\'s DOM', async () => {
    const w = window as unknown as { __pwned?: number }
    delete w.__pwned
    const evil = `<html><body>
      <script>window.__pwned = 1; document.title = 'PWNED_MARKER'</script>
      <header id="top"><h1>Safe title<script>window.__pwned = 2</script></h1></header>
      <section id="evil"><h2><img src="x" onerror="window.__pwned = 3">Menu<style>PWNED_MARKER{}</style></h2></section>
      <iframe src="javascript:window.__pwned = 4"></iframe>
      </body></html>`
    boot({ [SOURCE]: () => text(evil) })
    const list = await screen.findByRole('button', { name: /Parts of the page/ })
    await waitFor(() => expect(list).toHaveTextContent('2 parts'))
    fireEvent.click(list)
    expect(screen.getByRole('button', { name: 'Ask for a change to Safe title' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ask for a change to Menu' })).toBeInTheDocument()
    expect(w.__pwned).toBeUndefined()
    expect(document.title).not.toBe('PWNED_MARKER')
    expect(document.documentElement.outerHTML).not.toContain('PWNED_MARKER')
    expect(document.documentElement.outerHTML).not.toContain('__pwned')
    // the only frame in the app is the sandboxed page frame, and no image of the source was put in the document
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(document.querySelectorAll('img[src="x"], script:not([src])')).toHaveLength(0)
  })
})

describe('WEB-PAGE: the frame reloads as the team works', () => {
  it('after a burst of task and atom frames the frame is made again ONCE, no sooner than a stream frame plus the debounce', async () => {
    boot()
    await waitFor(() => expect(frame()).not.toBeNull())
    const first = frame()
    await screen.findByText('Live preview: it reloads as the team works')
    act(() => {
      for (let i = 0; i < 5; i += 1) h!.emit(i % 2 ? 'atom.updated' : 'task.updated', {})
    })
    expect(frame()).toBe(first)
    await waitFor(() => expect(frame()).not.toBe(first), { timeout: PAGE_RELOAD_MS + 3000 })
    const second = frame()
    expect(second.getAttribute('src')).toBe(FRAME)
    expect(second.getAttribute('sandbox')).toBe('')
    // five frames made ONE reload: the page's source was read twice (when the tab opened, and once for the burst), not six times
    expect(urls().filter((u) => u === SOURCE)).toHaveLength(2)
    // one more frame moves it once more
    act(() => h!.emit('task.updated', {}))
    await waitFor(() => expect(frame()).not.toBe(second), { timeout: PAGE_RELOAD_MS + 3000 })
    await waitFor(() => expect(urls().filter((u) => u === SOURCE)).toHaveLength(3))
  }, 15000)

  it('a frame that is not the run\'s (a chat message) does not reload it', async () => {
    boot()
    await waitFor(() => expect(frame()).not.toBeNull())
    const first = frame()
    act(() => h!.emit('chat.message', {}))
    await new Promise((r) => setTimeout(r, PAGE_RELOAD_MS + 300))
    expect(frame()).toBe(first)
  }, 10000)

  it('a finished run does not reload: its page cannot change', async () => {
    boot({}, '/team/web-design?tab=page', state({ status: 'idle' }))
    await waitFor(() => expect(frame()).not.toBeNull())
    await screen.findByText('The page as it was made')
    const first = frame()
    act(() => h!.emit('task.updated', {}))
    await new Promise((r) => setTimeout(r, PAGE_RELOAD_MS + 300))
    expect(frame()).toBe(first)
  }, 10000)
})
