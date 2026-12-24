import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { DEPARTMENTS, SHARED_STATUS, wireArtifact } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary } from '../test/libraryKit'
import type { RouteTable } from '../test/liveHarness'
import pageFrame from '../components/ui/PageFrame.tsx?raw'

/** Every Library source file and every stylesheet, by path (a scan that reads nothing proves nothing). */
const libraryScreens = import.meta.glob('../screens/library/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const stylesheets = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** The Library catalog's file viewer: a document, a table and a picture are React; only a page a team built is a (sandboxed) frame.
 *  Every read is by exact method + path + query; nothing here starts a run. */

afterEach(() => {
  vi.unstubAllGlobals()
  teardownLibrary()
})

const art = wireArtifact(1, {
  id: 'j2-run1/report',
  type: 'report',
  label: 'Quarterly report',
  tag: 'DOC',
  file: 'docs/',
  files: ['prd.md', 'results.csv', 'site/index.html', 'shot.png', 'logo.svg'],
  listing: {
    folder: 'docs',
    files: [
      { path: 'prd.md', bytes: 80 },
      { path: 'results.csv', bytes: 4000 },
      { path: 'site/index.html', bytes: 90 },
      { path: 'shot.png', bytes: 90 },
      { path: 'logo.svg', bytes: 90 },
    ],
  },
})
const Q = '&run=j2-run1&dept=web'
const text = (body: string, status = 200): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } })

const MD = '# Product spec\n\n1. Hero section\n2. Pricing table\n\n| Plan | Price |\n|---|---|\n| Pro | $9 |\n\nUse *italic* and [a link](https://x.y)\n\n> a quote'
const csv = (rows: number): string => ['name,total', ...Array.from({ length: rows }, (_, i) => `row-${i + 1},${i + 1}`)].join('\n')

async function open(extra: RouteTable, file: string) {
  const { net } = await mountLibrary('/library?tab=artifacts&team=web', {
    'GET /api/departments': DEPARTMENTS,
    'GET /api/needs-you': [],
    'GET /api/shared-library?dept=web': SHARED_STATUS,
    'GET /api/catalog?dept=web': { schema: 'library/1', artifacts: [art] },
    ...extra,
  })
  fireEvent.click(await screen.findByRole('button', { name: /Quarterly report/ }))
  fireEvent.click(await screen.findByRole('tab', { name: 'Human-readable' }))
  fireEvent.click(await screen.findByRole('button', { name: file }))
  return net
}
const reads = (net: Awaited<ReturnType<typeof open>>): string[] =>
  net.calls().map((c) => `${c.method} ${c.url}`).filter((u) => u.startsWith('GET /api/artifact?'))

describe('Catalog file viewer: a document is React, never the server page', () => {
  it('opens prd.md through markdown.tsx: its heading, list, table, italics and quote are drawn, and no frame is made', async () => {
    const net = await open({ [`GET /api/artifact?name=docs%2Fprd.md${Q}`]: () => text(MD) }, 'prd.md')
    const body = (await screen.findByRole('heading', { name: 'Product spec' })).parentElement as HTMLElement
    expect(within(body).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Hero section', 'Pricing table'])
    expect(within(body).getByRole('columnheader', { name: 'Price' })).toBeInTheDocument()
    expect(within(body).getByRole('cell', { name: '$9' })).toBeInTheDocument()
    expect(within(body).getByText('italic').tagName).toBe('EM')
    // markdown.tsx keeps a [label](url) as plain text on purpose (the page makes no external URL from a document)
    expect(body.textContent).toContain('[a link](https://x.y)')
    expect(body.querySelector('a')).toBeNull()
    expect(body.querySelector('blockquote')?.textContent).toContain('a quote')
    expect(document.querySelector('iframe')).toBeNull()
    // read once, as text, by its exact name; the server's /view page is never asked for
    expect(reads(net)).toEqual([`GET /api/artifact?name=docs%2Fprd.md${Q}`])
    expect(net.calls().some((c) => c.url.startsWith('/view'))).toBe(false)
    expect(net.unmatched()).toEqual([])
  })

  it('a page a team built is the one thing in a frame: sandbox="" on /view?name=, with no srcdoc and no text read', async () => {
    const net = await open({}, 'site/index.html')
    const frame = await waitFor(() => {
      const el = document.querySelector('iframe')
      if (!el) throw new Error('no frame')
      return el
    })
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('src')).toBe(`/view?name=docs%2Fsite%2Findex.html${Q}`)
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(reads(net)).toEqual([])
  })

  it('the frame is the shared PageFrame: its stage, its title and its Laptop / Phone switch, not a frame of the Library\'s own', async () => {
    await open({}, 'site/index.html')
    const frame = await waitFor(() => {
      const el = document.querySelector('iframe')
      if (!el) throw new Error('no frame')
      return el
    })
    expect(frame.className).toBe('pf-frame')
    expect(frame.closest('.pf-stage')).not.toBeNull()
    expect(frame.getAttribute('title')).toBe('site/index.html')
    const switcher = screen.getByRole('group', { name: 'Page width' })
    expect(within(switcher).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Laptop', 'true'],
      ['Phone', 'false'],
    ])
    fireEvent.click(within(switcher).getByRole('button', { name: 'Phone' }))
    expect(document.querySelector('.pf-stage')).toHaveAttribute('data-device', 'phone')
    // still the one frame, still no permission
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    expect(document.querySelector('iframe')?.getAttribute('sandbox')).toBe('')
  })

  it('no raw <iframe> is left in screens/library, no `fv-frame` in any source or stylesheet, and PageFrame owns the empty sandbox', () => {
    expect(Object.keys(libraryScreens).length).toBeGreaterThan(5)
    expect(Object.entries(libraryScreens).filter(([, code]) => /<iframe/i.test(code)).map(([file]) => file)).toEqual([])
    expect(Object.entries(libraryScreens).filter(([, code]) => code.includes('fv-frame')).map(([file]) => file)).toEqual([])
    expect(Object.keys(stylesheets).length).toBeGreaterThan(40)
    expect(Object.entries(stylesheets).filter(([, css]) => css.includes('fv-frame')).map(([file]) => file)).toEqual([])
    expect(libraryScreens['../screens/library/CatalogView.tsx']).toMatch(/import \{ PageFrame \} from '\.\.\/\.\.\/components\/ui\/PageFrame'/)
    expect(pageFrame.match(/<iframe[^>]*>/g)).toEqual(['<iframe key={reload} className="pf-frame" sandbox="" title={title} src={src} />'])
  })

  it('a file the server refuses (over its 2 MB read) says so; it is not cut to a part and shown as the whole', async () => {
    const net = await open({ [`GET /api/artifact?name=docs%2Fresults.csv${Q}`]: () => text('too big', 413) }, 'results.csv')
    expect(await screen.findByText('This file can’t be shown here (it may be over 2 MB).')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(net.unmatched()).toEqual([])
  })
})

describe('Catalog file viewer: a CSV is paged', () => {
  it('shows 50 rows of 120 with "1–50 of 120", then the next 50, then the last 20; every row is reachable', async () => {
    const net = await open({ [`GET /api/artifact?name=docs%2Fresults.csv${Q}`]: () => text(csv(120)) }, 'results.csv')
    expect(await screen.findByRole('columnheader', { name: 'total' })).toBeInTheDocument()
    const rows = (): string[] => [...document.querySelectorAll('.tr-table tbody tr')].map((r) => r.firstElementChild?.textContent ?? '')
    expect(rows()).toHaveLength(50)
    expect(rows()[0]).toBe('row-1')
    expect(rows()[49]).toBe('row-50')
    expect(screen.getByText('1–50 of 120')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(rows()[0]).toBe('row-51')
    expect(screen.getByText('51–100 of 120')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    expect(rows()).toHaveLength(20)
    expect(rows()[19]).toBe('row-120')
    expect(screen.getByText('101–120 of 120')).toBeInTheDocument()
    // paging is on the text already read: one request in all
    expect(reads(net)).toEqual([`GET /api/artifact?name=docs%2Fresults.csv${Q}`])
  })

  it('a table of 5,000 rows says "1–50 of 5,000", not the first 200 with no word', async () => {
    await open({ [`GET /api/artifact?name=docs%2Fresults.csv${Q}`]: () => text(csv(5000)) }, 'results.csv')
    expect(await screen.findByText('1–50 of 5,000')).toBeInTheDocument()
    expect(document.querySelectorAll('.tr-table tbody tr')).toHaveLength(50)
  })

  it('a quoted cell with a comma stays one cell, and a formula is only text', async () => {
    await open({ [`GET /api/artifact?name=docs%2Fresults.csv${Q}`]: () => text('name,total\n"Lovelace, Ada",=SUM(A1)\n') }, 'results.csv')
    expect(await screen.findByRole('cell', { name: 'Lovelace, Ada' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '=SUM(A1)' })).toBeInTheDocument()
    expect(screen.queryByText(/ of \d+$/)).toBeNull()
  })
})

describe('Catalog file viewer: a picture is an <img>, never a frame', () => {
  it('reads the bytes by exact URL and shows them from an object URL typed by the extension, and lets it go on close', async () => {
    const made: Blob[] = []
    const revoked: string[] = []
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (b: Blob) => {
        made.push(b)
        return 'blob:test-1'
      },
      revokeObjectURL: (u: string) => revoked.push(u),
    }))
    const net = await open({ [`GET /api/artifact?name=docs%2Flogo.svg${Q}`]: () => new Response(new Uint8Array([60, 115, 118, 103, 62]), { status: 200, headers: { 'Content-Type': 'text/plain' } }) }, 'logo.svg')
    const img = await screen.findByRole('img', { name: 'logo.svg' })
    expect(img).toHaveAttribute('src', 'blob:test-1')
    expect(made).toHaveLength(1)
    expect(made[0].type).toBe('image/svg+xml')
    expect(document.querySelector('iframe')).toBeNull()
    expect(reads(net)).toEqual([`GET /api/artifact?name=docs%2Flogo.svg${Q}`])
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    await waitFor(() => expect(revoked).toEqual(['blob:test-1']))
  })
})
