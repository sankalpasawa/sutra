/** The Result of a program: its runs for real, what one made, said and how it ran, and a long result read one part at a time. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import res from '../test/fixtures/teamResult.web-design.json'
import { bytesOf, serveResult } from '../test/resultServer'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Handler, Harness, RouteTable } from '../test/liveHarness'
import { TEAM, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'
import { ResultView } from '../screens/team/result/ResultView'

const GROUPS = 'GET /api/artifacts/groups?dept=web-design'
const RECORD = 'GET /api/run-output?dept=web-design&id=rr-build-1'
const RECORD2 = 'GET /api/run-output?dept=web-design&id=rr-build-2'
const CHUNK = 262144
/** A page of a text result is 250,000 bytes; a request asks for 3 more (the characters that straddle the edge). */
const PAGE = 250000
const part = (offset: number, limit: number, id = 'rr-build-1'): string => `GET /api/run-output/result?dept=web-design&id=${id}&limit=${limit}&offset=${offset}`
const PART0 = part(0, PAGE + 3)
const row0 = res.groups.groups[0].rows[0]
/** The same groups with only the first run, so that run is the latest. */
const ONE_RUN = { ...res.groups, groups: [{ ...res.groups.groups[0], rows: [{ ...row0, real_runs: row0.real_runs.slice(0, 1) }] }] }
const FINISHED: Given = { state: { status: 'waiting', outcome: 'Done' }, view: { tab: 'result' } }
/** "1 to 250,000 of 600,000 bytes", the way the pager writes it. */
const count = (from: number, to: number, of: number, unit = ' bytes'): string => `${from.toLocaleString('en-US')} to ${to.toLocaleString('en-US')} of ${of.toLocaleString('en-US')}${unit}`
const UNREAD = 'The result could not be read'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

function boot(routes: RouteTable, given: Given = {}): Mounted {
  h = routeFetch({ 'GET /api/artifacts?dept=web-design': res.listing, 'GET /api/artifact?name=receipts.jsonl&dept=web-design': () => new Response('', { status: 404 }), ...routes })
  return mountRun(<ResultView />, { ...FINISHED, ...given })
}
const choose = (name: string): void => void fireEvent.click(screen.getByRole('radio', { name }))

describe('a run for real', () => {
  it('asks for the groups, then the record of the run, then the first part of what it made', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: res.record, [PART0]: { text: '# The report\n\nIt works.', offset: 0, next: 23, size: 23, eof: true, name: 'report.md' }, [part(0, 26)]: { text: '# The report\n\nIt works.', offset: 0, next: 23, size: 23, eof: true, name: 'report.md' } })
    expect(await screen.findByRole('heading', { name: 'The report' })).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('run-output'))[0]).toBe(RECORD)
    expect(screen.getByText('It did what you asked for.')).toBeInTheDocument()
    expect(screen.getByText('The report is written to ~/Sutra/out/report.md.')).toHaveAttribute('title', 'Written by the Reviewer, who read the result')
  })

  it('shows the latest run, and an earlier one when it is picked', async () => {
    const second = { ...res.record, receipt: 'rr-build-2', status: 'partial', main_result: null, results: [], stdout: { tail: 'the second run', lines_total: 1, truncated: false } }
    boot({ [GROUPS]: res.groups, [RECORD]: { ...res.record, main_result: null, results: [], stdout: { tail: 'the first run', lines_total: 1, truncated: false } }, [RECORD2]: second })
    expect(await screen.findByText('the second run')).toBeInTheDocument()
    expect(screen.getByText('It did a part of what you asked for.')).toBeInTheDocument()
    const which = screen.getByRole('combobox', { name: 'Which run' })
    fireEvent.change(which, { target: { value: 'rr-build-1' } })
    expect(await screen.findByText('the first run')).toBeInTheDocument()
    expect(screen.queryByText('the second run')).toBeNull()
  })

  it('another run that cannot be read says so, and the run before it is gone from the page; the choice of the run stays', async () => {
    let no = true
    boot({ [GROUPS]: res.groups, [RECORD2]: { ...res.record, receipt: 'rr-build-2', main: null, main_result: null, results: [] }, [RECORD]: () => (no ? errorEnvelope(500, 'internal', 'boom') : new Response(JSON.stringify({ ...res.record, main: null, main_result: null, results: [] }), { headers: { 'Content-Type': 'application/json' } })) })
    const which = await screen.findByRole('combobox', { name: 'Which run' })
    await screen.findByRole('radio', { name: 'How it ran' })
    which.focus()
    fireEvent.change(which, { target: { value: 'rr-build-1' } })
    expect(await screen.findByText('The run could not be read')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'How it ran' })).toBeNull()
    expect(which).toHaveFocus()
    no = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('radio', { name: 'How it ran' })).toBeInTheDocument()
  })

  it('a page is a sandboxed frame, and no part of it is read as text', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: { ...res.record, main_result: { path: 'site/index.html', exists: true, size: 4096, text: true, copied: true, lines: 80 } } })
    const frame = (await screen.findByTitle('index.html')) as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('/api/run-output/view?dept=web-design&id=rr-build-1')
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(urls().some((u) => u.includes('/api/run-output/result'))).toBe(false)
  })

  it('a picture is the bytes of the result, and a drawing comes from the download, both in an <img>', async () => {
    const made: string[] = []
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (made.push(b.type), `blob:${made.length}`), revokeObjectURL: () => undefined }))
    const png = { ...res.record, main_result: { path: 'chart.png', exists: true, size: 90, text: false, copied: true, lines: 0 } }
    const bytes = (type: string) => () => new Response('x', { status: 200, headers: { 'Content-Type': type } })
    boot({ [GROUPS]: ONE_RUN, [RECORD]: png, 'GET /api/run-output/result?dept=web-design&id=rr-build-1': bytes('image/png') })
    expect((await screen.findByRole('img', { name: 'chart.png' })).tagName).toBe('IMG')
    cleanup()
    h!.restore()
    boot({ [GROUPS]: ONE_RUN, [RECORD]: { ...png, main_result: { ...png.main_result, path: 'plan.svg', text: true } }, 'GET /api/run-output/result?dept=web-design&id=rr-build-1&download=1': bytes('image/svg+xml') })
    expect((await screen.findByRole('img', { name: 'plan.svg' })).tagName).toBe('IMG')
    expect(made).toEqual(['image/png', 'image/svg+xml']) // typed by the file, whatever the server calls it
    expect(urls().some((u) => u.includes('/api/run-output/view'))).toBe(false)
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('a record that cannot be found (404) says so, never a blank panel', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: () => errorEnvelope(404, 'not_found', 'no such record') })
    expect(await screen.findByText('This run left no record that can be read here')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the folder' })).toBeDisabled()
  })

  it('a failed run shows how it ended and what it printed, not a result', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: { ...res.record, status: 'failed', exit: 2, main_result: null, results: [], stderr: { tail: 'Traceback: boom', lines_total: 1, truncated: false } } })
    expect(await screen.findByText('It ended with an error (2).')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'What it said' })).toBeChecked()
    expect(screen.getByRole('heading', { name: 'Errors and warnings' })).toBeInTheDocument()
    expect(screen.getByText('Traceback: boom')).toBeInTheDocument()
    choose('How it ran')
    expect(screen.getByText('python3 build.py')).toBeInTheDocument()
    expect(screen.getByText('1 file created, nothing else changed.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Open report/ })).toBeNull()
  })

  it('Open and Open the folder post {id} with the token, and say what the engine answered', async () => {
    const posts: unknown[] = []
    const answer = (a: object, status = 200): Handler => ({ body, headers }) => (posts.push([JSON.parse(String(body)), new Headers(headers).get('X-Sutra-Token')]), jsonResponse(a, status))
    boot({
      [GROUPS]: ONE_RUN,
      [RECORD]: { ...res.record, main_result: { ...res.record.main_result, size: 3 } },
      [part(0, 6)]: { text: 'abc', offset: 0, next: 3, size: 3, eof: true, name: 'report.md' },
      'POST /api/run-output/open?dept=web-design': answer({ ok: true }),
      'POST /api/run-output/folder?dept=web-design': answer({ ok: false, error: 'the file is not there any more' }, 409),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Open report.md' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open the folder' }))
    expect(await screen.findByText('the file is not there any more')).toBeInTheDocument()
    expect(posts).toEqual([[{ id: 'rr-build-1' }, api.token], [{ id: 'rr-build-1' }, api.token]])
    expect(api.token).toBeTruthy()
  })

  it('Run it again starts nothing: it puts the command to the Chief of Staff; a saved run has no such button', async () => {
    const small = { ...res.record, main_result: null, results: [] }
    const page = boot({ [GROUPS]: ONE_RUN, [RECORD]: small })
    await screen.findByText('wrote report.md')
    fireEvent.click(screen.getByRole('button', { name: 'Run it again' }))
    expect(page.went).toEqual([{ side: 'chat', of: '' }])
    expect(h!.calls().filter((c) => c.method !== 'GET')).toEqual([])
    cleanup()
    h!.restore()
    const run = 'j2-20261101-100000-aaaa'
    h = routeFetch({ [`GET /api/artifacts?dept=${TEAM}&run=${run}`]: res.listing, [`${GROUPS}&run=${run}`]: ONE_RUN, [`GET /api/run-output?dept=${TEAM}&id=rr-build-1&run=${run}`]: small, [`GET /api/artifact?name=receipts.jsonl&dept=${TEAM}&run=${run}`]: () => new Response('', { status: 404 }) })
    mountRun(<ResultView />, { ...FINISHED, run })
    await screen.findByText('wrote report.md')
    expect(screen.queryByRole('button', { name: 'Run it again' })).toBeNull()
  })
})

describe('a long text result is read one numbered part of bytes at a time', () => {
  /** A copied text result of these bytes: the record says its size, and every page is answered as the engine would cut it. */
  const long = (path: string, bytes: Uint8Array, said = bytes.length): RouteTable => ({
    [GROUPS]: ONE_RUN,
    [RECORD]: { ...res.record, main_result: { ...res.record.main_result, path, size: said, copied: true, text: true } },
    // every request a 600,000-byte result can make: its three pages from the start, and its three pages from the end (a log)
    ...Object.fromEntries(
      [
        [0, PAGE + 3],
        [250000, PAGE + 3],
        [500000, 100003],
        [350000, PAGE + 3],
        [100000, PAGE + 3],
        [0, 100003],
      ].map(([offset, limit]) => [part(offset, limit), () => serveResult(bytes, offset, limit, path)]),
    ),
  })
  const block = (c: string, n: number): string => c.repeat(n)
  /** 250,000 A's, 250,000 B's, 100,000 C's: every page has its own letter. */
  const ABC = bytesOf(block('A', 250000) + block('B', 250000) + block('C', 100000))
  const shown = (): string => document.querySelector('pre.fb-text')?.textContent ?? ''
  const pageNav = (): HTMLElement => screen.getByRole('navigation', { name: 'Result pages' })
  const noGrowing = (): void => {
    expect(screen.queryByRole('button', { name: /show (more|all|the part)/i })).toBeNull()
    expect(screen.queryByText(/show (more|all)/i)).toBeNull()
  }

  it('opens page 1 with the exact request, says which bytes of how many, and has no Show more or Show all', async () => {
    boot(long('notes.txt', ABC))
    expect(await screen.findByText(count(1, 250_000, 600_000))).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0])
    expect(PART0).toBe('GET /api/run-output/result?dept=web-design&id=rr-build-1&limit=250003&offset=0')
    expect(shown()).toBe(block('A', 250000))
    expect(screen.getByText('The parts are cut by size, so a line can go on in the next one.')).toBeInTheDocument()
    expect(within(pageNav()).getAllByRole('button').map((b) => b.textContent)).toEqual(['', '1', '2', '3', ''])
    expect(within(pageNav()).getByRole('button', { name: 'The page before' })).toBeDisabled()
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a page REPLACES the last one: page 2, page 3 and Prev each ask for their own bytes and never grow the text', async () => {
    boot(long('notes.txt', ABC))
    await screen.findByText(count(1, 250_000, 600_000))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    await screen.findByText(count(250_001, 500_000, 600_000))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'The next page' }))
    await screen.findByText(count(500_001, 600_000, 600_000))
    await waitFor(() => expect(shown()).toBe(block('C', 100000)))
    expect(within(pageNav()).getByRole('button', { name: 'The next page' })).toBeDisabled()
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'The page before' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0, part(250000, PAGE + 3), part(500000, 100003), part(250000, PAGE + 3)])
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a page turn moves neither the keyboard nor the scroll: the pager stays under the reader, the page below it changes', async () => {
    boot(long('notes.txt', ABC))
    await screen.findByText(count(1, 250_000, 600_000))
    const two = within(pageNav()).getByRole('button', { name: 'Page 2' })
    two.focus()
    fireEvent.click(two)
    await screen.findByText(count(250_001, 500_000, 600_000))
    expect(within(pageNav()).getByRole('button', { name: 'Page 2' })).toHaveFocus()
  })

  it('no character is lost or doubled at a page edge: 600,000 bytes of 3-byte characters, whose edges fall inside a character', async () => {
    const euro = bytesOf('€'.repeat(200000))
    boot(long('notes.txt', euro))
    await screen.findByText(count(1, 250_000, 600_000))
    const seen: string[] = [shown()]
    for (const [n, label] of [
      [2, count(250_001, 500_000, 600_000)],
      [3, count(500_001, 600_000, 600_000)],
    ] as const) {
      fireEvent.click(within(pageNav()).getByRole('button', { name: `Page ${n}` }))
      await screen.findByText(label)
      await waitFor(() => expect(shown()).not.toBe(seen[seen.length - 1]))
      seen.push(shown())
    }
    expect(seen.join('')).toBe('€'.repeat(200000))
    // page 1 holds the characters that BEGIN in bytes 0..249,999: 83,334 of them (the last one ends at byte 250,001, in the slack)
    expect(seen.map((t) => Array.from(t).length)).toEqual([83334, 83333, 33333])
    expect(h!.unmatched()).toEqual([])
  })

  it('a log opens on its LAST page, which is a whole page, in one request, and Prev walks back toward its start', async () => {
    boot(long('run.log', ABC))
    expect(await screen.findByText(count(350_001, 600_000, 600_000))).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(350000, PAGE + 3)])
    expect(shown()).toBe(block('B', 150000) + block('C', 100000))
    expect(within(pageNav()).getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'The page before' }))
    await screen.findByText(count(100_001, 350_000, 600_000))
    await waitFor(() => expect(shown()).toBe(block('A', 150000) + block('B', 100000)))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'The page before' }))
    await screen.findByText(count(1, 100_000, 600_000))
    await waitFor(() => expect(shown()).toBe(block('A', 100000)))
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(350000, PAGE + 3), part(100000, PAGE + 3), part(0, 100003)])
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a result that fits one page has no pager and no note, and asks for its own length + 3 bytes', async () => {
    const small = bytesOf('# Short\n\nIt fits.\n')
    boot({ [GROUPS]: ONE_RUN, [RECORD]: { ...res.record, main_result: { ...res.record.main_result, size: small.length } }, [part(0, small.length + 3)]: () => serveResult(small, 0, small.length + 3) })
    expect(await screen.findByRole('heading', { name: 'Short' })).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, small.length + 3)])
    expect(document.querySelector('.ui-pager')).toBeNull()
    expect(screen.queryByText(/cut by size/)).toBeNull()
    noGrowing()
  })

  it('a copy that is not the size the record says (redaction changes it) is laid out again on its real size', async () => {
    const real = bytesOf('d'.repeat(300000))
    boot(
      {
        [GROUPS]: ONE_RUN,
        [RECORD]: { ...res.record, main_result: { ...res.record.main_result, path: 'notes.txt', size: 100 } },
        [part(0, 103)]: () => serveResult(real, 0, 103),
        [part(0, PAGE + 3)]: () => serveResult(real, 0, PAGE + 3),
      },
    )
    expect(await screen.findByText(count(1, 250_000, 300_000))).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, 103), part(0, PAGE + 3)])
    await waitFor(() => expect(shown()).toBe(block('d', 250000)))
  })

  it('a slower answer to an older page never replaces the page that was asked for last', async () => {
    let release: (r: Response) => void = () => undefined
    const slow = new Promise<Response>((res) => (release = res))
    boot({ ...long('notes.txt', ABC), [part(250000, PAGE + 3)]: () => slow })
    await screen.findByText(count(1, 250_000, 600_000))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 3' }))
    await waitFor(() => expect(shown()).toBe(block('C', 100000)))
    release(new Response(JSON.stringify(serveResult(ABC, 250000, PAGE + 3)), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await new Promise((r) => setTimeout(r, 30))
    expect(shown()).toBe(block('C', 100000)) // page 2's late answer was dropped
    expect(screen.getByText(count(500_001, 600_000, 600_000))).toBeInTheDocument()
  })

  it('a turned page is a new text box, so it starts at its top (a box scrolled down on page 1 does not carry its scroll to page 2)', async () => {
    boot(long('notes.txt', ABC))
    await screen.findByText(count(1, 250_000, 600_000))
    const before = document.querySelector('pre.fb-text')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(document.querySelector('pre.fb-text')).not.toBe(before)
  })

  it('a page that cannot be read says so beside the page that is on screen, and Try again asks for the same bytes', async () => {
    let tries = 0
    boot({ ...long('notes.txt', ABC), [part(250000, PAGE + 3)]: () => (++tries === 1 ? errorEnvelope(500, 'internal', 'boom') : serveResult(ABC, 250000, PAGE + 3)) })
    await screen.findByText(count(1, 250_000, 600_000))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This part could not be read.')
    expect(shown()).toBe(block('A', 250000)) // the page already read stays
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0, part(250000, PAGE + 3), part(250000, PAGE + 3)])
  })

  it('a first part that cannot be read says so, never a blank panel', async () => {
    boot({ ...long('notes.txt', ABC), [PART0]: () => errorEnvelope(500, 'internal', 'boom') })
    expect(await screen.findByText(UNREAD)).toBeInTheDocument()
    expect(document.querySelector('.ui-pager')).toBeNull()
  })

  it('a table is read part after part from where each ended, so its header and rows are whole, and its ROWS are paged (50 a page), never by bytes', async () => {
    const rows = Array.from({ length: 12000 }, (_, i) => `${i + 1},name ${i + 1},${'x'.repeat(10)}`)
    const csv = bytesOf(['id,name,note', ...rows].join('\n') + '\n')
    const first = serveResult(csv, 0, CHUNK)
    const second = serveResult(csv, first.next, CHUNK)
    expect(first.eof).toBe(false)
    expect(second.eof).toBe(true)
    boot(
      {
        [GROUPS]: ONE_RUN,
        [RECORD]: { ...res.record, main_result: { ...res.record.main_result, path: 'rows.csv', size: csv.length, lines: 12001 } },
        [part(0, CHUNK)]: first,
        [part(first.next, CHUNK)]: second,
      },
    )
    expect(await screen.findByRole('columnheader', { name: 'id' })).toBeInTheDocument()
    expect(await screen.findByText(count(1, 50, 12_000, ''))).toBeInTheDocument() // the table's own pager, whole file read
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, CHUNK), part(first.next, CHUNK)])
    expect(screen.queryByRole('navigation', { name: 'Result pages' })).toBeNull()
    expect(screen.queryByText(/bytes/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(await screen.findByText(count(51, 100, 12_000, ''))).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '51' })).toBeInTheDocument()
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a table whose part does not move on is a failure, said in words, after one request: never a table that looks whole', async () => {
    const stuck = { text: 'id,name\n1,Ann\n', offset: 0, next: 0, size: 900000, eof: false, name: 'rows.csv' }
    boot(
      {
        [GROUPS]: ONE_RUN,
        [RECORD]: { ...res.record, main_result: { ...res.record.main_result, path: 'rows.csv', size: 900000, lines: 30000 } },
        [part(0, CHUNK)]: stuck,
      },
    )
    expect(await screen.findByText('The rest of the table could not be read. The whole file is in the folder.')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'id' })).toBeInTheDocument() // what was read is shown, with the sentence under it
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, CHUNK)])
  })

  it('a table that cannot be read after its first part keeps the rows it has and says so', async () => {
    const rows = Array.from({ length: 12000 }, (_, i) => `${i + 1},name ${i + 1},${'x'.repeat(10)}`)
    const csv = bytesOf(['id,name,note', ...rows].join('\n') + '\n')
    const first = serveResult(csv, 0, CHUNK)
    boot(
      {
        [GROUPS]: ONE_RUN,
        [RECORD]: { ...res.record, main_result: { ...res.record.main_result, path: 'rows.csv', size: csv.length } },
        [part(0, CHUNK)]: first,
        [part(first.next, CHUNK)]: () => errorEnvelope(500, 'internal', 'boom'),
      },
    )
    expect(await screen.findByText('The rest of the table could not be read. The whole file is in the folder.')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'id' })).toBeInTheDocument()
  })
})
