import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { api } from '../api/client'
import state from '../test/fixtures/teamState.web-design.json'
import res from '../test/fixtures/teamResult.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { errorEnvelope, routeFetch, type Handler, type Harness, type RouteTable } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'
import { bytesOf, serveResult } from '../test/resultServer'
import source from '../screens/team/RunResult.tsx?raw'

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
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
const NO_RUNS = { schema: 'artifacts-groups/1', main: 'report', groups: [] }

let h: Harness | null = null
afterEach(() => {
  cleanup()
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

function boot(extra: RouteTable, path: string, st: object = state): void {
  h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: st, [ARTS]: res.listing, ...extra })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const text = (body: string, offset: number, next: number, eof: boolean) => ({ text: body, offset, next, size: 600000, eof, name: 'report.md' })
const html = (body: string, status = 200): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } })

describe('Result tab: a real run', () => {
  it('asks for the groups, then the record of the run, then the first part of the result with the engine\'s own parameters', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: res.record, [PART0]: text('# The report\n\nIt works.', 0, 22, false) }, '/team/web-design?tab=result')
    expect(await screen.findByRole('heading', { name: 'The report' })).toBeInTheDocument()
    const got = urls().filter((u) => u.includes('/api/run-output') || u.includes('/groups'))
    expect(got).toEqual([GROUPS, RECORD, PART0])
    expect(h!.unmatched()).toEqual([])
    // the record is the main result: the files of the run are not read a second time for it
    expect(urls().filter((u) => u === ARTS)).toHaveLength(1)
    // the latest run is shown, in the engine's words and with the home folder as ~
    expect(screen.getByText('Your result')).toBeInTheDocument()
    expect(screen.getByText(/In ~\/Sutra\/out/)).toBeInTheDocument()
    expect(screen.getByText('The report is written to ~/Sutra/out/report.md.')).toBeInTheDocument()
  })

  it('reads the latest run (the last of the list), and the earlier one on its own click', async () => {
    boot(
      { [GROUPS]: res.groups, [RECORD2]: { ...res.record, receipt: 'rr-build-2' }, [RECORD]: res.record, [part(0, PAGE + 3, 'rr-build-2')]: text('# Second', 0, 8, true), [PART0]: text('# First', 0, 7, true) },
      '/team/web-design?tab=result',
    )
    await screen.findByRole('heading', { name: 'Second' })
    fireEvent.click(screen.getByRole('button', { name: /Earlier runs/ }))
    fireEvent.click(await screen.findByRole('button', { name: '27 Nov 2026, 05:10' }))
    await screen.findByRole('heading', { name: 'First' })
    expect(screen.getByText(/\(an earlier run\)/)).toBeInTheDocument()
  })

  it('a page result is a sandboxed frame on /api/run-output/view, and no part of it is read as text', async () => {
    const page = { ...res.record, main_result: { path: 'site/index.html', exists: true, size: 4096, text: true, copied: true, lines: 80 } }
    boot({ [GROUPS]: ONE_RUN, [RECORD]: page }, '/team/web-design?tab=result')
    const frame = (await screen.findByTitle('index.html')) as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('/api/run-output/view?dept=web-design&id=rr-build-1')
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(urls().some((u) => u.includes('/api/run-output/result'))).toBe(false)
  })

  it('a record that cannot be found (404) says so in one exact sentence, never a blank panel', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: () => errorEnvelope(404, 'not_found', 'no such record') }, '/team/web-design?tab=result')
    expect(await screen.findByText('This result is in your folder; its record could not be read here.')).toBeInTheDocument()
  })

  it('a failed run shows the code\'s own reason and what it printed, not a result', async () => {
    const failed = { ...res.record, status: 'failed', exit: 2, main_result: null, results: [], stderr: { tail: 'Traceback: boom', lines_total: 1, truncated: false } }
    boot({ [GROUPS]: ONE_RUN, [RECORD]: failed }, '/team/web-design?tab=result')
    expect(await screen.findByText('It ended with exit code 2.')).toBeInTheDocument()
    expect(screen.getByText('Ran, but it failed')).toBeInTheDocument()
    expect(screen.getByText('Traceback: boom')).toHaveClass('tr-err')
    expect(screen.getByText('What it created before it failed')).toBeInTheDocument()
    expect(screen.queryByText('Your result')).not.toBeInTheDocument()
  })
})

describe('Result tab: a long text result is read one numbered page of bytes at a time (PAG-11)', () => {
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
  const shown = (): string => document.querySelector('.tr-text')?.textContent ?? ''
  const pageNav = (): HTMLElement => screen.getByRole('navigation', { name: 'Result pages' })
  const noGrowing = (): void => {
    expect(screen.queryByRole('button', { name: /show (more|all|the part)/i })).toBeNull()
    expect(screen.queryByText(/show (more|all)/i)).toBeNull()
  }

  it('opens page 1 with the exact request, says which bytes of how many, and has no Show more or Show all', async () => {
    boot(long('notes.txt', ABC), '/team/web-design?tab=result')
    expect(await screen.findByText('1–250,000 of 600,000 bytes')).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0])
    expect(PART0).toBe('GET /api/run-output/result?dept=web-design&id=rr-build-1&limit=250003&offset=0')
    expect(shown()).toBe(block('A', 250000))
    expect(screen.getByText('Pages are cut by size, so a line can run on to the next page.')).toBeInTheDocument()
    expect(within(pageNav()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Prev', '1', '2', '3', 'Next'])
    expect(within(pageNav()).getByRole('button', { name: 'Prev' })).toBeDisabled()
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a page REPLACES the last one: page 2, page 3 and Prev each ask for their own bytes and never grow the text', async () => {
    boot(long('notes.txt', ABC), '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    await screen.findByText('250,001–500,000 of 600,000 bytes')
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Next' }))
    await screen.findByText('500,001–600,000 of 600,000 bytes')
    await waitFor(() => expect(shown()).toBe(block('C', 100000)))
    expect(within(pageNav()).getByRole('button', { name: 'Next' })).toBeDisabled()
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Prev' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0, part(250000, PAGE + 3), part(500000, 100003), part(250000, PAGE + 3)])
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a page turn moves neither the keyboard nor the scroll: the pager stays under the reader, the page below it changes', async () => {
    boot(long('notes.txt', ABC), '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    const two = within(pageNav()).getByRole('button', { name: 'Page 2' })
    two.focus()
    fireEvent.click(two)
    await screen.findByText('250,001–500,000 of 600,000 bytes')
    expect(screen.getByRole('heading', { name: 'notes.txt' })).not.toHaveFocus()
    expect(within(pageNav()).getByRole('button', { name: 'Page 2' })).toHaveFocus()
  })

  it('no character is lost or doubled at a page edge: 600,000 bytes of 3-byte characters, whose edges fall inside a character', async () => {
    const euro = bytesOf('€'.repeat(200000))
    boot(long('notes.txt', euro), '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    const seen: string[] = [shown()]
    for (const [n, label] of [
      [2, '250,001–500,000 of 600,000 bytes'],
      [3, '500,001–600,000 of 600,000 bytes'],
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
    boot(long('run.log', ABC), '/team/web-design?tab=result')
    expect(await screen.findByText('350,001–600,000 of 600,000 bytes')).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(350000, PAGE + 3)])
    expect(shown()).toBe(block('B', 150000) + block('C', 100000))
    expect(within(pageNav()).getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Prev' }))
    await screen.findByText('100,001–350,000 of 600,000 bytes')
    await waitFor(() => expect(shown()).toBe(block('A', 150000) + block('B', 100000)))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Prev' }))
    await screen.findByText('1–100,000 of 600,000 bytes')
    await waitFor(() => expect(shown()).toBe(block('A', 100000)))
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(350000, PAGE + 3), part(100000, PAGE + 3), part(0, 100003)])
    noGrowing()
    expect(h!.unmatched()).toEqual([])
  })

  it('a result that fits one page has no pager and no note, and asks for its own length + 3 bytes', async () => {
    const small = bytesOf('# Short\n\nIt fits.\n')
    boot({ [GROUPS]: ONE_RUN, [RECORD]: { ...res.record, main_result: { ...res.record.main_result, size: small.length } }, [part(0, small.length + 3)]: () => serveResult(small, 0, small.length + 3) }, '/team/web-design?tab=result')
    expect(await screen.findByRole('heading', { name: 'Short' })).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, small.length + 3)])
    expect(document.querySelector('.ui-pager')).toBeNull()
    expect(screen.queryByText(/Pages are cut by size/)).toBeNull()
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
      '/team/web-design?tab=result',
    )
    expect(await screen.findByText('1–250,000 of 300,000 bytes')).toBeInTheDocument()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, 103), part(0, PAGE + 3)])
    await waitFor(() => expect(shown()).toBe(block('d', 250000)))
  })

  it('a slower answer to an older page never replaces the page that was asked for last', async () => {
    let release: (r: Response) => void = () => undefined
    const slow = new Promise<Response>((res) => (release = res))
    boot({ ...long('notes.txt', ABC), [part(250000, PAGE + 3)]: () => slow }, '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 3' }))
    await waitFor(() => expect(shown()).toBe(block('C', 100000)))
    release(new Response(JSON.stringify(serveResult(ABC, 250000, PAGE + 3)), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await new Promise((r) => setTimeout(r, 30))
    expect(shown()).toBe(block('C', 100000)) // page 2's late answer was dropped
    expect(screen.getByText('500,001–600,000 of 600,000 bytes')).toBeInTheDocument()
  })

  it('a turned page is a new text box, so it starts at its top (a box scrolled down on page 1 does not carry its scroll to page 2)', async () => {
    boot(long('notes.txt', ABC), '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    const before = document.querySelector('.tr-text')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(document.querySelector('.tr-text')).not.toBe(before)
  })

  it('a page that cannot be read says so beside the page that is on screen, and Try again asks for the same bytes', async () => {
    let tries = 0
    boot({ ...long('notes.txt', ABC), [part(250000, PAGE + 3)]: () => (++tries === 1 ? errorEnvelope(500, 'internal', 'boom') : serveResult(ABC, 250000, PAGE + 3)) }, '/team/web-design?tab=result')
    await screen.findByText('1–250,000 of 600,000 bytes')
    fireEvent.click(within(pageNav()).getByRole('button', { name: 'Page 2' }))
    expect(await screen.findByText('This part of the result could not be read.')).toHaveAttribute('role', 'alert')
    expect(shown()).toBe(block('A', 250000)) // the page already read stays
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(shown()).toBe(block('B', 250000)))
    expect(screen.queryByText('This part of the result could not be read.')).toBeNull()
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([PART0, part(250000, PAGE + 3), part(250000, PAGE + 3)])
  })

  it('a first page that cannot be read says the record could not be read, never a blank panel', async () => {
    boot({ ...long('notes.txt', ABC), [PART0]: () => errorEnvelope(500, 'internal', 'boom') }, '/team/web-design?tab=result')
    expect(await screen.findByText('This result is in your folder; its record could not be read here.')).toBeInTheDocument()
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
      '/team/web-design?tab=result',
    )
    expect(await screen.findByRole('columnheader', { name: 'id' })).toBeInTheDocument()
    expect(await screen.findByText('1–50 of 12,000')).toBeInTheDocument() // the table's own pager, whole file read
    expect(urls().filter((u) => u.includes('/api/run-output/result'))).toEqual([part(0, CHUNK), part(first.next, CHUNK)])
    expect(screen.queryByRole('navigation', { name: 'Result pages' })).toBeNull()
    expect(screen.queryByText(/bytes/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    expect(await screen.findByText('51–100 of 12,000')).toBeInTheDocument()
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
      '/team/web-design?tab=result',
    )
    expect(await screen.findByText('This result is in your folder; its record could not be read here.')).toBeInTheDocument()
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
      '/team/web-design?tab=result',
    )
    expect(await screen.findByText('This result is in your folder; its record could not be read here.')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'id' })).toBeInTheDocument()
  })

  it('the viewer has no Show more, Show all or Show the part before in its words', () => {
    expect(source).not.toMatch(/Show more|Show all|Show the part before|show earlier/i)
  })
})

describe('Result tab: no run record', () => {
  const ONE_DOC = { deliverables: [{ name: 'brief', label: 'Brief', form: 'doc', file: 'PRD.md', type: 'brief' }], records: [] }
  const ONE_PAGE = { deliverables: [{ name: 'site', label: 'Site', form: 'page', file: 'index.html', type: 'site' }], records: [] }

  it('falls back to the output type\'s own file, read from /api/artifact (and never from the run\'s printed output)', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: 'report' }, [ARTS]: res.listing, 'GET /api/artifact?name=report.md&dept=web-design': () => html('# The entry file') }, '/team/web-design?tab=result')
    expect(await screen.findByRole('heading', { name: 'The entry file' })).toBeInTheDocument()
    expect(urls().some((u) => u.startsWith('GET /api/run-output'))).toBe(false)
  })

  it('a page as the only file is shown in a sandboxed frame on /view', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: '' }, [ARTS]: ONE_PAGE }, '/team/web-design?tab=result')
    const frame = await waitFor(() => {
      const f = document.querySelector('iframe')
      if (!f) throw new Error('no frame yet')
      return f
    })
    expect(frame.getAttribute('src')).toBe('/view?name=index.html&dept=web-design')
    expect(frame.getAttribute('sandbox')).toBe('')
  })

  it('a document as the only file is read as text and rendered as Markdown', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: '' }, [ARTS]: ONE_DOC, 'GET /api/artifact?name=PRD.md&dept=web-design': () => html('## Scope\n\n- one') }, '/team/web-design?tab=result')
    expect(await screen.findByRole('heading', { name: 'Scope' })).toBeInTheDocument()
  })

  it('several files and none the main one: points to the Files tab', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: '' }, [ARTS]: res.listing }, '/team/web-design?tab=result')
    const link = await screen.findByRole('link', { name: 'See all files' })
    expect(link.getAttribute('href')).toBe('/team/web-design?tab=files')
  })

  it('no files and a run still going: says the result will appear, not a blank panel', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: '' }, [ARTS]: { deliverables: [], records: [] } }, '/team/web-design?tab=result', { ...state, status: 'running' })
    expect(await screen.findByText('Your result will appear here when the team finishes.')).toBeInTheDocument()
  })
})

describe('Result tab: Open file and Show in folder', () => {
  it('post {id} to /api/run-output/open and /folder with the token, and say what the engine answered', async () => {
    const sent: Array<{ url: string; token: string | null; body: unknown }> = []
    const post =
      (reply: object, status = 200): Handler =>
      (init) => {
        sent.push({ url: init.url, token: new Headers(init.headers).get('X-Sutra-Token'), body: JSON.parse(String(init.body)) })
        return new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } })
      }
    boot(
      {
        [GROUPS]: ONE_RUN,
        [RECORD]: res.record,
        [PART0]: text('# R', 0, 3, true),
        'POST /api/run-output/open?dept=web-design': post({ ok: true }),
        'POST /api/run-output/folder?dept=web-design': post({ ok: false, error: 'The folder is gone.' }, 409),
      },
      '/team/web-design?tab=result',
    )
    await screen.findByRole('heading', { name: 'R' })
    fireEvent.click(screen.getByRole('button', { name: 'Open file' }))
    expect(await screen.findByText('Opened on your computer.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show in folder' }))
    expect(await screen.findByText('The folder is gone.')).toBeInTheDocument()
    expect(api.token).toBeTruthy()
    expect(sent).toEqual([
      { url: '/api/run-output/open?dept=web-design', token: api.token, body: { id: 'rr-build-1' } },
      { url: '/api/run-output/folder?dept=web-design', token: api.token, body: { id: 'rr-build-1' } },
    ])
  })
})

describe('the tab is in the address', () => {
  it('?tab=result selects Result and ?tab=files selects Files, and choosing a tab writes it', async () => {
    boot({ [GROUPS]: { ...NO_RUNS, main: '' }, [ARTS]: { deliverables: [], records: [] } }, '/team/web-design?tab=files')
    const files = await screen.findByRole('tab', { name: 'Files' })
    expect(files).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Result' }))
    expect(where()).toBe('/team/web-design?tab=result')
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Result' })).toHaveAttribute('aria-selected', 'true'))
    expect(screen.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Result', 'Files', 'How it was made', 'Map'])
  })
})
