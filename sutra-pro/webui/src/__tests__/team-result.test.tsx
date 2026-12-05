import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import state from '../test/fixtures/teamState.web-design.json'
import res from '../test/fixtures/teamResult.web-design.json'
import { errorEnvelope, routeFetch, type Handler, type Harness, type RouteTable } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const GROUPS = 'GET /api/artifacts/groups?dept=web-design'
const RECORD = 'GET /api/run-output?dept=web-design&id=rr-build-1'
const RECORD2 = 'GET /api/run-output?dept=web-design&id=rr-build-2'
const CHUNK = 262144
const PART0 = `GET /api/run-output/result?dept=web-design&id=rr-build-1&limit=${CHUNK}&offset=0`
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
  h = routeFetch({ 'GET /api/departments/web-design': DEPT, [STATE]: st, [ARTS]: res.listing, ...extra })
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
      { [GROUPS]: res.groups, [RECORD2]: { ...res.record, receipt: 'rr-build-2' }, [RECORD]: res.record, 'GET /api/run-output/result?dept=web-design&id=rr-build-2&limit=262144&offset=0': text('# Second', 0, 8, true), [PART0]: text('# First', 0, 7, true) },
      '/team/web-design?tab=result',
    )
    await screen.findByRole('heading', { name: 'Second' })
    fireEvent.click(screen.getByRole('button', { name: /Earlier runs/ }))
    fireEvent.click(await screen.findByRole('button', { name: '27 Nov 2026, 05:10' }))
    await screen.findByRole('heading', { name: 'First' })
    expect(screen.getByText(/\(an earlier run\)/)).toBeInTheDocument()
  })

  it('shows more by asking for the next part from where the last one ended', async () => {
    boot({ [GROUPS]: ONE_RUN, [RECORD]: res.record, [PART0]: text('# One\n', 0, 6, false), [`GET /api/run-output/result?dept=web-design&id=rr-build-1&limit=${CHUNK}&offset=6`]: text('\nmore text', 6, 16, true) }, '/team/web-design?tab=result')
    await screen.findByRole('heading', { name: 'One' })
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await screen.findByText('more text')
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('a page result is a sandboxed frame on /api/run-output/view, and no part of it is read as text', async () => {
    const page = { ...res.record, main_result: { path: 'site/index.html', exists: true, size: 4096, text: true, copied: true, lines: 80 } }
    boot({ [GROUPS]: ONE_RUN, [RECORD]: page }, '/team/web-design?tab=result')
    const frame = (await screen.findByTitle('index.html')) as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('/api/run-output/view?dept=web-design&id=rr-build-1')
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(urls().some((u) => u.includes('/api/run-output/result'))).toBe(false)
  })

  it('a picture result is an <img> on the result route', async () => {
    const pic = { ...res.record, main_result: { path: 'chart.png', exists: true, size: 4096, text: false, copied: true, lines: 0 } }
    boot({ [GROUPS]: ONE_RUN, [RECORD]: pic }, '/team/web-design?tab=result')
    const img = (await screen.findByRole('img', { name: 'chart.png' })) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/api/run-output/result?dept=web-design&id=rr-build-1')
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
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Result', 'Files', 'How it was made'])
  })
})
